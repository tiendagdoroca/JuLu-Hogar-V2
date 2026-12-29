import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eraser,
  Eye,
  Loader2,
  Paintbrush,
  Pipette,
  Redo2,
  RotateCcw,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { BottomSheet } from '../BottomSheet';
import {
  recolorPixelData,
  rgbToHex,
  type RgbColor,
} from '../../lib/canvasRecolor';
import { uploadProductImage } from '../../lib/cloudinary';
import {
  CUSTOM_COLOR_MAX_LENGTH,
  DEFAULT_CUSTOM_COLOR_HEX,
  isLightSwatchHex,
  resolveProductColorHex,
  sanitizeColorName,
} from '../../lib/colorVariants';
import { normalizeHex } from '../../lib/format';
import {
  PRODUCT_COLOR_HEX,
  PRODUCT_COLOR_OPTIONS,
  type ProductImage,
} from '../../types/store';

interface ColorVariantRecolorSheetProps {
  open: boolean;
  baseImages: ProductImage[];
  productSlug: string;
  originalColor?: string;
  onGetIdToken: () => Promise<string>;
  existingVariantColors: string[];
  onClose: () => void;
  onApprove: (color: string, uploaded: ProductImage[], hex?: string) => void;
}

type ToolMode = 'pick' | 'protect' | 'erase';

interface ViewState {
  scale: number;
  x: number;
  y: number;
}

interface PhotoSnapshot {
  sourceRgb: RgbColor | null;
  pickPoint: { x: number; y: number } | null;
  tolerance: number;
  /** Immutable mask reference for this history entry. */
  mask: Uint8Array;
}

interface PhotoEditorRecord {
  index: number;
  url: string;
  loading: boolean;
  error: string | null;
  width: number;
  height: number;
  fullImage: HTMLImageElement | null;
  previewSrc: ImageData | null;
  thumbSrc: ImageData | null;
  mask: Uint8Array | null;
  sourceRgb: RgbColor | null;
  pickPoint: { x: number; y: number } | null;
  tolerance: number;
  history: PhotoSnapshot[];
  historyIndex: number;
  thumbUrl: string | null;
}

interface UploadProgress {
  active: boolean;
  current: number;
  total: number;
  percent: number;
}

const MAX_PREVIEW_DIM = 720;
const MAX_THUMB_DIM = 140;
const MAX_HISTORY_STEPS = 30;
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.5;

const CHECKER_BG_CLASS =
  'bg-[#f3f4f6] bg-[linear-gradient(45deg,#d1d5db_25%,transparent_25%),linear-gradient(-45deg,#d1d5db_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#d1d5db_75%),linear-gradient(-45deg,transparent_75%,#d1d5db_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0]';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function maskHasAnyProtected(mask: Uint8Array | null): boolean {
  if (!mask) return false;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > 0) return true;
  }
  return false;
}

function getDefaultSourcePixel(imageData: ImageData): { rgb: RgbColor; x: number; y: number } {
  const { data, width, height } = imageData;
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  for (let radius = 0; radius < Math.min(width, height) / 4; radius += 4) {
    for (let dy = -radius; dy <= radius; dy += 4) {
      for (let dx = -radius; dx <= radius; dx += 4) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = (y * width + x) * 4;
        if (data[i + 3] > 200) {
          return { rgb: { r: data[i], g: data[i + 1], b: data[i + 2] }, x, y };
        }
      }
    }
  }
  return { rgb: { r: 190, g: 30, b: 30 }, x: cx, y: cy };
}

function pickInitialTargetColor(originalColor?: string, existingColors: string[] = []): string {
  const blocked = new Set([originalColor ?? '', ...existingColors]);
  const candidate = PRODUCT_COLOR_OPTIONS.find((c) => !blocked.has(c));
  return candidate ?? PRODUCT_COLOR_OPTIONS.find((c) => c !== originalColor) ?? 'Azul';
}

function renderRecoloredThumbDataUrl(
  record: PhotoEditorRecord,
  targetHex: string
): string | null {
  const src = record.thumbSrc;
  if (!src || !record.sourceRgb) return null;

  const canvas = document.createElement('canvas');
  canvas.width = src.width;
  canvas.height = src.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let thumbMask: Uint8Array | null = null;
  if (record.mask && maskHasAnyProtected(record.mask) && record.width > 0 && record.height > 0) {
    thumbMask = new Uint8Array(src.width * src.height);
    for (let y = 0; y < src.height; y++) {
      const sy = Math.min(record.height - 1, Math.floor((y * record.height) / src.height));
      for (let x = 0; x < src.width; x++) {
        const sx = Math.min(record.width - 1, Math.floor((x * record.width) / src.width));
        thumbMask[y * src.width + x] = record.mask[sy * record.width + sx];
      }
    }
  }

  const out = ctx.createImageData(src.width, src.height);
  recolorPixelData(src.data, out.data, {
    sourceRgb: record.sourceRgb,
    targetHex,
    tolerance: record.tolerance,
    protectedMask: thumbMask,
  });
  ctx.putImageData(out, 0, 0);
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function ColorVariantRecolorSheet({
  open,
  baseImages,
  productSlug,
  originalColor,
  onGetIdToken,
  existingVariantColors,
  onClose,
  onApprove,
}: ColorVariantRecolorSheetProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [targetColor, setTargetColor] = useState<string>('Azul');
  const [isCustomColor, setIsCustomColor] = useState(false);
  const [customColorName, setCustomColorName] = useState('');
  const [customColorHex, setCustomColorHex] = useState(DEFAULT_CUSTOM_COLOR_HEX);
  const [tool, setTool] = useState<ToolMode>('pick');
  const [brushSize, setBrushSize] = useState(28);
  const [showOriginal, setShowOriginal] = useState(false);
  const [view, setView] = useState<ViewState>({ scale: 1, x: 0, y: 0 });
  const [renderTick, setRenderTick] = useState(0);

  const [thumbMeta, setThumbMeta] = useState<
    Array<{ url: string; loading: boolean; error: string | null; thumbUrl: string | null; protected: boolean }>
  >([]);
  const [activeMeta, setActiveMeta] = useState<{
    loading: boolean;
    error: string | null;
    width: number;
    height: number;
    sourceRgb: RgbColor | null;
    pickPoint: { x: number; y: number } | null;
    tolerance: number;
    hasMask: boolean;
    historyIndex: number;
    historyLength: number;
  }>({
    loading: false,
    error: null,
    width: 0,
    height: 0,
    sourceRgb: null,
    pickPoint: null,
    tolerance: 24,
    hasMask: false,
    historyIndex: -1,
    historyLength: 0,
  });

  const [uploadProgress, setUploadProgress] = useState<UploadProgress>({
    active: false,
    current: 0,
    total: 0,
    percent: 0,
  });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [approvedNotice, setApprovedNotice] = useState<string | null>(null);

  const effectiveTargetColorName = isCustomColor
    ? sanitizeColorName(customColorName, CUSTOM_COLOR_MAX_LENGTH)
    : targetColor;
  const effectiveTargetHex = isCustomColor
    ? normalizeHex(customColorHex, DEFAULT_CUSTOM_COLOR_HEX)
    : resolveProductColorHex(targetColor) ?? PRODUCT_COLOR_HEX.Azul;

  const recordsRef = useRef<PhotoEditorRecord[]>([]);
  const activeIndexRef = useRef(0);
  const targetHexRef = useRef<string>(PRODUCT_COLOR_HEX.Azul);
  const toleranceBeforeDragRef = useRef<number | null>(null);

  activeIndexRef.current = activeIndex;
  targetHexRef.current = effectiveTargetHex;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Gesture / stroke refs.
  const viewRef = useRef<ViewState>({ scale: 1, x: 0, y: 0 });
  viewRef.current = view;
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const isDrawingRef = useRef(false);
  const strokeModifiedRef = useRef(false);
  const strokeBackupMaskRef = useRef<Uint8Array | null>(null);
  const lastDrawPtRef = useRef<{ x: number; y: number } | null>(null);
  const isPinchingRef = useRef(false);
  const pinchStartRef = useRef<{
    midX: number;
    midY: number;
    dist: number;
    view: ViewState;
  } | null>(null);

  const syncUiFromRecords = useCallback((idxOverride?: number) => {
    const records = recordsRef.current;
    const idx = clamp(idxOverride ?? activeIndexRef.current, 0, Math.max(0, records.length - 1));
    setThumbMeta(
      records.map((r) => ({
        url: r.url,
        loading: r.loading,
        error: r.error,
        thumbUrl: r.thumbUrl,
        protected: maskHasAnyProtected(r.mask),
      }))
    );
    const active = records[idx];
    if (!active) {
      setActiveMeta({
        loading: false,
        error: null,
        width: 0,
        height: 0,
        sourceRgb: null,
        pickPoint: null,
        tolerance: 24,
        hasMask: false,
        historyIndex: -1,
        historyLength: 0,
      });
      return;
    }
    setActiveMeta({
      loading: active.loading,
      error: active.error,
      width: active.width,
      height: active.height,
      sourceRgb: active.sourceRgb ? { ...active.sourceRgb } : null,
      pickPoint: active.pickPoint ? { ...active.pickPoint } : null,
      tolerance: active.tolerance,
      hasMask: maskHasAnyProtected(active.mask),
      historyIndex: active.historyIndex,
      historyLength: active.history.length,
    });
  }, []);

  const refreshThumbForIndex = useCallback(
    (idx: number, hexOverride?: string) => {
      const record = recordsRef.current[idx];
      if (!record || !record.thumbSrc || !record.sourceRgb) return;
      record.thumbUrl = renderRecoloredThumbDataUrl(record, hexOverride ?? targetHexRef.current);
    },
    []
  );

  const pushSnapshot = useCallback(
    (idx: number, overrides?: Partial<PhotoSnapshot>) => {
      const record = recordsRef.current[idx];
      if (!record || !record.mask) return;
      const baseIndex = record.historyIndex;
      const prevEntry = baseIndex >= 0 ? record.history[baseIndex] : null;
      const snapshot: PhotoSnapshot = {
        sourceRgb:
          overrides && 'sourceRgb' in overrides
            ? overrides.sourceRgb ?? null
            : record.sourceRgb,
        pickPoint:
          overrides && 'pickPoint' in overrides
            ? overrides.pickPoint ?? null
            : record.pickPoint,
        tolerance: overrides?.tolerance ?? record.tolerance,
        mask: overrides?.mask ?? prevEntry?.mask ?? new Uint8Array(record.mask),
      };

      const truncated = record.history.slice(0, baseIndex + 1);
      truncated.push(snapshot);
      const maxLen = MAX_HISTORY_STEPS + 1;
      if (truncated.length > maxLen) {
        truncated.splice(0, truncated.length - maxLen);
      }
      record.history = truncated;
      record.historyIndex = truncated.length - 1;
      refreshThumbForIndex(idx);
      syncUiFromRecords(idx);
      setRenderTick((t) => t + 1);
    },
    [refreshThumbForIndex, syncUiFromRecords]
  );

  const applySnapshot = useCallback(
    (idx: number, snap: PhotoSnapshot) => {
      const record = recordsRef.current[idx];
      if (!record) return;
      record.sourceRgb = snap.sourceRgb ? { ...snap.sourceRgb } : null;
      record.pickPoint = snap.pickPoint ? { ...snap.pickPoint } : null;
      record.tolerance = snap.tolerance;
      record.mask = new Uint8Array(snap.mask);
      refreshThumbForIndex(idx);
      setShowOriginal(false);
      setApprovedNotice(null);
      setUploadError(null);
      syncUiFromRecords(idx);
      setRenderTick((t) => t + 1);
    },
    [refreshThumbForIndex, syncUiFromRecords]
  );

  const handleUndo = useCallback(() => {
    const idx = activeIndexRef.current;
    const record = recordsRef.current[idx];
    if (!record || record.historyIndex <= 0) return;
    record.historyIndex -= 1;
    applySnapshot(idx, record.history[record.historyIndex]);
  }, [applySnapshot]);

  const handleRedo = useCallback(() => {
    const idx = activeIndexRef.current;
    const record = recordsRef.current[idx];
    if (!record || record.historyIndex >= record.history.length - 1) return;
    record.historyIndex += 1;
    applySnapshot(idx, record.history[record.historyIndex]);
  }, [applySnapshot]);

  const clampView = useCallback((scale: number, x: number, y: number): ViewState => {
    const nextScale = clamp(scale, MIN_ZOOM, MAX_ZOOM);
    if (nextScale <= 1.001) {
      return { scale: 1, x: 0, y: 0 };
    }
    const vp = viewportRef.current;
    const st = stageRef.current;
    const vpW = vp ? vp.clientWidth : 320;
    const vpH = vp ? vp.clientHeight : 320;
    const stW = st ? st.offsetWidth : vpW;
    const stH = st ? st.offsetHeight : vpH;
    const maxX = Math.max(vpW * 0.35, (stW * nextScale - vpW * 0.25) / 2);
    const maxY = Math.max(vpH * 0.35, (stH * nextScale - vpH * 0.25) / 2);
    return {
      scale: nextScale,
      x: clamp(x, -maxX, maxX),
      y: clamp(y, -maxY, maxY),
    };
  }, []);

  const applyZoomFactor = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const curr = viewRef.current;
      const nextScale = clamp(curr.scale * factor, MIN_ZOOM, MAX_ZOOM);
      if (Math.abs(nextScale - curr.scale) < 0.001) return;
      if (nextScale <= 1.001) {
        setView({ scale: 1, x: 0, y: 0 });
        return;
      }
      const vp = viewportRef.current;
      if (vp && clientX !== undefined && clientY !== undefined) {
        const rect = vp.getBoundingClientRect();
        const relX = clientX - (rect.left + rect.width / 2);
        const relY = clientY - (rect.top + rect.height / 2);
        const imgX = (relX - curr.x) / curr.scale;
        const imgY = (relY - curr.y) / curr.scale;
        setView(clampView(nextScale, relX - imgX * nextScale, relY - imgY * nextScale));
      } else {
        const ratio = nextScale / curr.scale;
        setView(clampView(nextScale, curr.x * ratio, curr.y * ratio));
      }
    },
    [clampView]
  );

  const handleResetView = useCallback(() => {
    setView({ scale: 1, x: 0, y: 0 });
  }, []);

  // Desktop mouse wheel zoom (non-passive so the page does not scroll).
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !open) return;
    const onWheel = (e: WheelEvent) => {
      const active = recordsRef.current[activeIndexRef.current];
      if (!active || active.loading || active.error) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      applyZoomFactor(factor, e.clientX, e.clientY);
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [applyZoomFactor, open]);

  const baseUrlsKey = baseImages.map((img) => img.secureUrl).join('|');

  // Load ALL base PNGs with crossOrigin="anonymous" when opened.
  useEffect(() => {
    if (!open || baseImages.length === 0) return;
    let cancelled = false;

    const initialColor = pickInitialTargetColor(originalColor, existingVariantColors);
    const initialHex = resolveProductColorHex(initialColor) ?? PRODUCT_COLOR_HEX.Azul;
    setTargetColor(initialColor);
    setIsCustomColor(false);
    setCustomColorName('');
    setCustomColorHex(DEFAULT_CUSTOM_COLOR_HEX);
    targetHexRef.current = initialHex;
    setActiveIndex(0);
    activeIndexRef.current = 0;
    setTool('pick');
    setShowOriginal(false);
    setView({ scale: 1, x: 0, y: 0 });
    setUploadProgress({ active: false, current: 0, total: 0, percent: 0 });
    setUploadError(null);
    setApprovedNotice(null);
    activePointersRef.current.clear();
    isDrawingRef.current = false;
    isPinchingRef.current = false;
    pinchStartRef.current = null;
    strokeBackupMaskRef.current = null;
    strokeModifiedRef.current = false;
    toleranceBeforeDragRef.current = null;

    recordsRef.current = baseImages.map((img, index) => ({
      index,
      url: img.secureUrl,
      loading: true,
      error: null,
      width: 0,
      height: 0,
      fullImage: null,
      previewSrc: null,
      thumbSrc: null,
      mask: null,
      sourceRgb: null,
      pickPoint: null,
      tolerance: 24,
      history: [],
      historyIndex: -1,
      thumbUrl: null,
    }));
    syncUiFromRecords(0);

    baseImages.forEach((baseImg, index) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';

      img.onload = () => {
        if (cancelled) return;
        const record = recordsRef.current[index];
        if (!record) return;
        try {
          const natW = img.naturalWidth || img.width;
          const natH = img.naturalHeight || img.height;

          const pScale = Math.min(1, MAX_PREVIEW_DIM / Math.max(natW, natH));
          const pw = Math.max(1, Math.round(natW * pScale));
          const ph = Math.max(1, Math.round(natH * pScale));
          const off = document.createElement('canvas');
          off.width = pw;
          off.height = ph;
          const offCtx = off.getContext('2d', { willReadFrequently: true });
          if (!offCtx) {
            throw new Error('No se pudo inicializar el lienzo.');
          }
          offCtx.drawImage(img, 0, 0, pw, ph);
          const previewSrc = offCtx.getImageData(0, 0, pw, ph);

          const tScale = Math.min(1, MAX_THUMB_DIM / Math.max(natW, natH));
          const tw = Math.max(1, Math.round(natW * tScale));
          const th = Math.max(1, Math.round(natH * tScale));
          const tCanvas = document.createElement('canvas');
          tCanvas.width = tw;
          tCanvas.height = th;
          const tCtx = tCanvas.getContext('2d', { willReadFrequently: true });
          const thumbSrc = tCtx ? (tCtx.drawImage(img, 0, 0, tw, th), tCtx.getImageData(0, 0, tw, th)) : null;

          const suggested = getDefaultSourcePixel(previewSrc);
          const initPt = { x: suggested.x / pw, y: suggested.y / ph };
          const initialMask = new Uint8Array(pw * ph);

          record.loading = false;
          record.error = null;
          record.width = pw;
          record.height = ph;
          record.fullImage = img;
          record.previewSrc = previewSrc;
          record.thumbSrc = thumbSrc;
          record.mask = initialMask;
          record.sourceRgb = suggested.rgb;
          record.pickPoint = initPt;
          record.tolerance = 24;
          record.history = [
            {
              sourceRgb: { ...suggested.rgb },
              pickPoint: { ...initPt },
              tolerance: 24,
              mask: new Uint8Array(initialMask),
            },
          ];
          record.historyIndex = 0;
          record.thumbUrl = renderRecoloredThumbDataUrl(record, targetHexRef.current);

          syncUiFromRecords();
          if (index === activeIndexRef.current) {
            setRenderTick((t) => t + 1);
          }
        } catch {
          record.loading = false;
          record.error = 'La imagen no permite edición (error CORS).';
          syncUiFromRecords();
        }
      };

      img.onerror = () => {
        if (cancelled) return;
        const record = recordsRef.current[index];
        if (!record) return;
        record.loading = false;
        record.error = 'No se pudo cargar la foto base con permisos CORS.';
        syncUiFromRecords();
      };

      img.src = baseImg.secureUrl;
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrlsKey, open]);

  // Render active photo preview canvas.
  useEffect(() => {
    const record = recordsRef.current[activeIndex];
    const canvas = displayCanvasRef.current;
    const src = record?.previewSrc;
    if (!canvas || !record || !src) return;

    if (canvas.width !== src.width || canvas.height !== src.height) {
      canvas.width = src.width;
      canvas.height = src.height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (showOriginal || !record.sourceRgb) {
      ctx.putImageData(src, 0, 0);
      return;
    }

    const out = ctx.createImageData(src.width, src.height);
    recolorPixelData(src.data, out.data, {
      sourceRgb: record.sourceRgb,
      targetHex: effectiveTargetHex,
      tolerance: record.tolerance,
      protectedMask: record.mask,
    });
    ctx.putImageData(out, 0, 0);
  }, [activeIndex, effectiveTargetHex, renderTick, showOriginal]);

  // Render translucent brush overlay for protected areas on active photo.
  useEffect(() => {
    const record = recordsRef.current[activeIndex];
    const overlay = overlayCanvasRef.current;
    const mask = record?.mask;
    if (!overlay || !record || !mask || record.width <= 0 || record.height <= 0) return;

    if (overlay.width !== record.width || overlay.height !== record.height) {
      overlay.width = record.width;
      overlay.height = record.height;
    }
    const ctx = overlay.getContext('2d');
    if (!ctx) return;

    if (tool === 'pick' && !isDrawingRef.current) {
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      return;
    }

    const imgData = ctx.createImageData(overlay.width, overlay.height);
    const d = imgData.data;
    for (let p = 0; p < mask.length; p++) {
      if (mask[p] > 0) {
        const i = p << 2;
        d[i] = 245;
        d[i + 1] = 158;
        d[i + 2] = 11;
        d[i + 3] = 115;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }, [activeIndex, renderTick, tool]);

  const handleSelectPhoto = (idx: number) => {
    if (idx === activeIndexRef.current || idx < 0 || idx >= recordsRef.current.length) return;
    if (uploadProgress.active) return;
    activePointersRef.current.clear();
    isDrawingRef.current = false;
    isPinchingRef.current = false;
    pinchStartRef.current = null;
    strokeBackupMaskRef.current = null;
    strokeModifiedRef.current = false;
    lastDrawPtRef.current = null;
    toleranceBeforeDragRef.current = null;
    setShowOriginal(false);
    setView({ scale: 1, x: 0, y: 0 });
    setActiveIndex(idx);
    activeIndexRef.current = idx;
    syncUiFromRecords(idx);
    setRenderTick((t) => t + 1);
  };

  // Convert screen-space pointer coordinates to exact preview canvas pixels (works at any zoom/pan).
  const getCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = (clientX - rect.left) / rect.width;
    const normY = (clientY - rect.top) / rect.height;
    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return null;
    return {
      x: clamp(Math.floor(normX * canvas.width), 0, canvas.width - 1),
      y: clamp(Math.floor(normY * canvas.height), 0, canvas.height - 1),
      normX,
      normY,
    };
  };

  const paintMaskSegment = useCallback(
    (x0: number, y0: number, x1: number, y1: number, value: 0 | 1) => {
      const record = recordsRef.current[activeIndexRef.current];
      const mask = record?.mask;
      const src = record?.previewSrc;
      if (!record || !mask || !src) return;
      const { width, height } = src;
      const r = Math.max(4, Math.round(brushSize));
      const r2 = r * r;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(2, r * 0.25)));
      let changed = false;

      for (let s = 0; s <= steps; s++) {
        const cx = Math.round(x0 + (dx * s) / steps);
        const cy = Math.round(y0 + (dy * s) / steps);
        const minY = Math.max(0, cy - r);
        const maxY = Math.min(height - 1, cy + r);
        const minX = Math.max(0, cx - r);
        const maxX = Math.min(width - 1, cx + r);
        for (let py = minY; py <= maxY; py++) {
          const oy = py - cy;
          for (let px = minX; px <= maxX; px++) {
            const ox = px - cx;
            if (ox * ox + oy * oy <= r2) {
              const idx = py * width + px;
              if (mask[idx] !== value) {
                mask[idx] = value;
                changed = true;
              }
            }
          }
        }
      }

      if (changed) {
        strokeModifiedRef.current = true;
        setRenderTick((t) => t + 1);
      }
    },
    [brushSize]
  );

  const cancelActiveStroke = useCallback(() => {
    if (!isDrawingRef.current) return;
    const idx = activeIndexRef.current;
    const record = recordsRef.current[idx];
    const backup = strokeBackupMaskRef.current;
    if (backup && record) {
      record.mask = backup;
      syncUiFromRecords(idx);
      setRenderTick((t) => t + 1);
    }
    isDrawingRef.current = false;
    strokeModifiedRef.current = false;
    strokeBackupMaskRef.current = null;
    lastDrawPtRef.current = null;
  }, [syncUiFromRecords]);

  const beginPinchFromActivePointers = () => {
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length < 2) return;
    const [p1, p2] = pts;
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const dist = Math.max(12, Math.hypot(p2.x - p1.x, p2.y - p1.y));
    isPinchingRef.current = true;
    pinchStartRef.current = {
      midX,
      midY,
      dist,
      view: { ...viewRef.current },
    };
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const idx = activeIndexRef.current;
    const record = recordsRef.current[idx];
    if (!record || record.loading || record.error || uploadProgress.active) return;
    e.stopPropagation();

    const pointers = activePointersRef.current;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture support
    }

    // Second finger entered: cancel any active stroke immediately and switch to pinch/pan.
    if (pointers.size >= 2) {
      cancelActiveStroke();
      beginPinchFromActivePointers();
      return;
    }

    if (isPinchingRef.current) return;

    const pt = getCanvasPoint(e.clientX, e.clientY);
    const src = record.previewSrc;
    if (!pt || !src) return;

    if (tool === 'pick') {
      const pIdx = (pt.y * src.width + pt.x) * 4;
      if (src.data[pIdx + 3] < 20) return;
      const nextRgb: RgbColor = {
        r: src.data[pIdx],
        g: src.data[pIdx + 1],
        b: src.data[pIdx + 2],
      };
      const nextPt = { x: pt.normX, y: pt.normY };
      record.sourceRgb = nextRgb;
      record.pickPoint = nextPt;
      setShowOriginal(false);
      pushSnapshot(idx, { sourceRgb: nextRgb, pickPoint: nextPt });
      return;
    }

    if (record.mask) {
      strokeBackupMaskRef.current = new Uint8Array(record.mask);
    }
    isDrawingRef.current = true;
    strokeModifiedRef.current = false;
    lastDrawPtRef.current = { x: pt.x, y: pt.y };
    paintMaskSegment(pt.x, pt.y, pt.x, pt.y, tool === 'protect' ? 1 : 0);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = activePointersRef.current;
    if (!pointers.has(e.pointerId)) return;
    e.stopPropagation();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size >= 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(pointers.values());
      const start = pinchStartRef.current;
      const currMidX = (p1.x + p2.x) / 2;
      const currMidY = (p1.y + p2.y) / 2;
      const currDist = Math.max(12, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const nextScale = clamp(start.view.scale * (currDist / start.dist), MIN_ZOOM, MAX_ZOOM);

      const vp = viewportRef.current;
      if (vp) {
        const rect = vp.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const startRelX = start.midX - cx;
        const startRelY = start.midY - cy;
        const imgX = (startRelX - start.view.x) / start.view.scale;
        const imgY = (startRelY - start.view.y) / start.view.scale;
        const currRelX = currMidX - cx;
        const currRelY = currMidY - cy;
        setView(clampView(nextScale, currRelX - imgX * nextScale, currRelY - imgY * nextScale));
      }
      return;
    }

    if (!isDrawingRef.current || isPinchingRef.current || tool === 'pick') return;
    const pt = getCanvasPoint(e.clientX, e.clientY);
    const prev = lastDrawPtRef.current;
    if (!pt || !prev) return;
    paintMaskSegment(prev.x, prev.y, pt.x, pt.y, tool === 'protect' ? 1 : 0);
    lastDrawPtRef.current = { x: pt.x, y: pt.y };
  };

  const handleViewportPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = activePointersRef.current;
    pointers.delete(e.pointerId);

    if (isDrawingRef.current) {
      const idx = activeIndexRef.current;
      const record = recordsRef.current[idx];
      const shouldCommit = strokeModifiedRef.current && record?.mask !== null;
      isDrawingRef.current = false;
      strokeModifiedRef.current = false;
      strokeBackupMaskRef.current = null;
      lastDrawPtRef.current = null;
      if (shouldCommit && record?.mask) {
        pushSnapshot(idx, { mask: new Uint8Array(record.mask) });
      }
    }

    if (pointers.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointers.size === 0) {
      isPinchingRef.current = false;
    }
  };

  const handleClearMask = () => {
    const idx = activeIndexRef.current;
    const record = recordsRef.current[idx];
    if (!record?.mask || !maskHasAnyProtected(record.mask)) return;
    const nextMask = new Uint8Array(record.mask.length);
    record.mask = nextMask;
    pushSnapshot(idx, { mask: new Uint8Array(nextMask) });
  };

  const handleToleranceDragStart = () => {
    const record = recordsRef.current[activeIndexRef.current];
    if (record && toleranceBeforeDragRef.current === null) {
      toleranceBeforeDragRef.current = record.tolerance;
    }
  };

  const handleToleranceChange = (value: number) => {
    const idx = activeIndexRef.current;
    const record = recordsRef.current[idx];
    if (!record) return;
    record.tolerance = value;
    setActiveMeta((prev) => ({ ...prev, tolerance: value }));
    setRenderTick((t) => t + 1);
  };

  const handleToleranceCommit = () => {
    const idx = activeIndexRef.current;
    const record = recordsRef.current[idx];
    const before = toleranceBeforeDragRef.current;
    toleranceBeforeDragRef.current = null;
    if (record && before !== null && before !== record.tolerance) {
      pushSnapshot(idx, { tolerance: record.tolerance });
    }
  };

  const refreshAllThumbsForHex = useCallback(
    (nextHex: string) => {
      targetHexRef.current = nextHex;
      recordsRef.current.forEach((_, idx) => {
        refreshThumbForIndex(idx, nextHex);
      });
      syncUiFromRecords();
      setRenderTick((t) => t + 1);
    },
    [refreshThumbForIndex, syncUiFromRecords]
  );

  const handleSelectTargetColor = (color: string) => {
    const nextHex = resolveProductColorHex(color) ?? PRODUCT_COLOR_HEX.Azul;
    setIsCustomColor(false);
    setTargetColor(color);
    setApprovedNotice(null);
    setUploadError(null);
    refreshAllThumbsForHex(nextHex);
  };

  const handleSelectCustomTargetColor = () => {
    const nextHex = normalizeHex(customColorHex, DEFAULT_CUSTOM_COLOR_HEX);
    setIsCustomColor(true);
    setApprovedNotice(null);
    setUploadError(null);
    refreshAllThumbsForHex(nextHex);
  };

  const handleCustomHexChange = (rawHex: string) => {
    const normalized = normalizeHex(rawHex, DEFAULT_CUSTOM_COLOR_HEX);
    setCustomColorHex(normalized);
    setApprovedNotice(null);
    setUploadError(null);
    refreshAllThumbsForHex(normalized);
  };

  const handleApproveAndUploadAll = async () => {
    const records = recordsRef.current;
    if (records.length === 0) return;
    if (!effectiveTargetColorName) {
      setUploadError('Escribí el nombre del color personalizado (máx. 24 caracteres).');
      return;
    }
    if (records.some((r) => r.loading || r.error || !r.fullImage || !r.sourceRgb)) {
      setUploadError('Esperá a que carguen todas las fotos base sin errores.');
      return;
    }

    setUploadError(null);
    setApprovedNotice(null);
    setUploadProgress({ active: true, current: 0, total: records.length, percent: 2 });

    try {
      const idToken = await onGetIdToken();
      if (!idToken) {
        setUploadError('Iniciá sesión como administrador para subir la variante.');
        setUploadProgress({ active: false, current: 0, total: 0, percent: 0 });
        return;
      }

      const safeSlug = (productSlug || 'producto').replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
      const safeColor = effectiveTargetColorName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-');

      const uploadedImages: ProductImage[] = [];

      // Process and upload sequentially to guarantee exact original order.
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        const img = record.fullImage!;
        const basePct = Math.round((i / records.length) * 100);
        setUploadProgress({
          active: true,
          current: i + 1,
          total: records.length,
          percent: Math.max(4, basePct + Math.round(25 / records.length)),
        });

        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;

        const fullCanvas = document.createElement('canvas');
        fullCanvas.width = natW;
        fullCanvas.height = natH;
        const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
        if (!fullCtx) {
          throw new Error(`No se pudo generar el PNG de la foto ${i + 1}.`);
        }
        fullCtx.drawImage(img, 0, 0, natW, natH);
        const srcData = fullCtx.getImageData(0, 0, natW, natH);

        let fullMask: Uint8Array | null = null;
        if (record.mask && maskHasAnyProtected(record.mask) && record.width > 0 && record.height > 0) {
          const pw = record.width;
          const ph = record.height;
          fullMask = new Uint8Array(natW * natH);
          for (let y = 0; y < natH; y++) {
            const sy = Math.min(ph - 1, Math.floor((y * ph) / natH));
            for (let x = 0; x < natW; x++) {
              const sx = Math.min(pw - 1, Math.floor((x * pw) / natW));
              fullMask[y * natW + x] = record.mask[sy * pw + sx];
            }
          }
        }

        const outData = fullCtx.createImageData(natW, natH);
        recolorPixelData(srcData.data, outData.data, {
          sourceRgb: record.sourceRgb!,
          targetHex: effectiveTargetHex,
          tolerance: record.tolerance,
          protectedMask: fullMask,
        });
        fullCtx.putImageData(outData, 0, 0);

        const blob = await new Promise<Blob>((resolve, reject) => {
          fullCanvas.toBlob(
            (result) => {
              if (result) resolve(result);
              else reject(new Error(`No se pudo exportar la foto ${i + 1}.`));
            },
            'image/png'
          );
        });

        const file = new File([blob], `${safeSlug}-${safeColor || 'color'}-${i + 1}.png`, {
          type: 'image/png',
        });

        const uploaded = await uploadProductImage(file, idToken);
        uploadedImages.push(uploaded);

        setUploadProgress({
          active: true,
          current: i + 1,
          total: records.length,
          percent: Math.round(((i + 1) / records.length) * 100),
        });
      }

      onApprove(effectiveTargetColorName, uploadedImages, effectiveTargetHex);
      setApprovedNotice(
        `Variante "${effectiveTargetColorName}" subida con ${uploadedImages.length} ${
          uploadedImages.length === 1 ? 'foto' : 'fotos'
        } y stock 0.`
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudieron subir las fotos recoloreadas.';
      setUploadError(msg);
    } finally {
      window.setTimeout(() => {
        setUploadProgress({ active: false, current: 0, total: 0, percent: 0 });
      }, 300);
    }
  };

  const aspectRatio =
    activeMeta.width > 0 && activeMeta.height > 0
      ? `${activeMeta.width} / ${activeMeta.height}`
      : '1 / 1';
  const canUndo = activeMeta.historyIndex > 0;
  const canRedo =
    activeMeta.historyIndex >= 0 && activeMeta.historyIndex < activeMeta.historyLength - 1;
  const isZoomed = view.scale > 1.01;
  const anyLoading = thumbMeta.length === 0 || thumbMeta.some((t) => t.loading);
  const anyError = thumbMeta.some((t) => Boolean(t.error));
  const totalCount = baseImages.length;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Recolorear fotos base"
      variant="dark"
      zIndexClass="z-[80]"
      maxWidthClass="sm:max-w-xl"
      maxHeightClass="max-h-[96dvh]"
      bodyClassName="px-4 py-3.5 space-y-3"
      footer={
        <div className="px-4 py-3 border-t border-white/8 bg-[#131614] space-y-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {uploadProgress.active && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#C3CBC5]">
                <span>
                  Subiendo {uploadProgress.current} de {uploadProgress.total}...
                </span>
                <span className="tabular-nums">{uploadProgress.percent}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#D5E0D7] transition-all duration-300"
                  style={{ width: `${Math.max(4, uploadProgress.percent)}%` }}
                />
              </div>
            </div>
          )}
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={uploadProgress.active}
              onClick={onClose}
              className="px-4 h-11 rounded-full text-xs font-semibold text-[#C3CBC5] hover:text-[#F3F4F1] disabled:opacity-40"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={totalCount === 0 || anyLoading || anyError || uploadProgress.active || !effectiveTargetColorName}
              onClick={() => void handleApproveAndUploadAll()}
              className="px-5 h-11 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold hover:opacity-90 disabled:opacity-45 inline-flex items-center gap-2"
            >
              {uploadProgress.active ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    Subiendo {uploadProgress.current}/{uploadProgress.total}
                  </span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>
                    Aprobar y subir todas ({totalCount})
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      }
    >
      {/* Thumbnail Strip for all base photos */}
      {totalCount > 1 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#A1A8A3]">
            <span>
              Fotos de la variante ({activeIndex + 1} de {totalCount})
            </span>
            <span>Tocá una miniatura para ajustar</span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {thumbMeta.map((thumb, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={`${thumb.url}-${idx}`}
                  type="button"
                  disabled={uploadProgress.active}
                  onClick={() => handleSelectPhoto(idx)}
                  aria-label={`Editar foto ${idx + 1}`}
                  aria-pressed={isSelected}
                  className={`relative w-16 h-16 rounded-xl overflow-hidden border-2 shrink-0 transition-all ${CHECKER_BG_CLASS} ${
                    isSelected
                      ? 'border-[#F3F4F1] scale-[1.03]'
                      : thumb.error
                        ? 'border-red-400/70'
                        : 'border-white/15 opacity-80 hover:opacity-100'
                  }`}
                >
                  {thumb.loading ? (
                    <div className="w-full h-full flex items-center justify-center bg-black/25 text-white">
                      <Loader2 className="w-4 h-4 animate-spin" />
                    </div>
                  ) : thumb.error ? (
                    <div className="w-full h-full flex items-center justify-center bg-red-950/75 text-red-200">
                      <AlertCircle className="w-4 h-4" />
                    </div>
                  ) : (
                    <img
                      src={thumb.thumbUrl || thumb.url}
                      alt={`Foto ${idx + 1}`}
                      className="w-full h-full object-contain p-0.5"
                    />
                  )}
                  <span className="absolute bottom-0.5 left-0.5 px-1.5 py-0.2 rounded bg-black/75 text-[10px] font-bold text-white tabular-nums">
                    {idx + 1}
                  </span>
                  {thumb.protected && (
                    <span
                      title="Tiene zonas protegidas"
                      className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-black/60"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Top Action Bar: Undo/Redo + Zoom controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={handleUndo}
            aria-label="Deshacer"
            title="Deshacer"
            className="w-9 h-9 rounded-xl border border-white/12 bg-[#0B0D0C] text-[#F3F4F1] inline-flex items-center justify-center hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={handleRedo}
            aria-label="Rehacer"
            title="Rehacer"
            className="w-9 h-9 rounded-xl border border-white/12 bg-[#0B0D0C] text-[#F3F4F1] inline-flex items-center justify-center hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={view.scale <= MIN_ZOOM + 0.01}
            onClick={() => applyZoomFactor(1 / ZOOM_STEP)}
            aria-label="Alejar"
            title="Alejar"
            className="w-9 h-9 rounded-xl border border-white/12 bg-[#0B0D0C] text-[#F3F4F1] inline-flex items-center justify-center hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="min-w-[40px] text-center text-xs font-semibold tabular-nums text-[#C3CBC5]">
            {view.scale.toFixed(1)}×
          </span>
          <button
            type="button"
            disabled={view.scale >= MAX_ZOOM - 0.01}
            onClick={() => applyZoomFactor(ZOOM_STEP)}
            aria-label="Acercar"
            title="Acercar"
            className="w-9 h-9 rounded-xl border border-white/12 bg-[#0B0D0C] text-[#F3F4F1] inline-flex items-center justify-center hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!isZoomed}
            onClick={handleResetView}
            className="h-9 px-3 rounded-xl border border-white/12 bg-[#0B0D0C] text-xs font-semibold text-[#F3F4F1] hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            Ajustar
          </button>
        </div>
      </div>

      {/* Interactive Zoomable Checkerboard Viewport */}
      <div className="space-y-2">
        <div
          ref={viewportRef}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerEnd}
          onPointerCancel={handleViewportPointerEnd}
          style={{ touchAction: 'none' }}
          className={`relative w-full h-[36dvh] sm:h-[38dvh] mx-auto rounded-2xl border border-white/15 overflow-hidden select-none touch-none flex items-center justify-center ${CHECKER_BG_CLASS}`}
        >
          {activeMeta.loading && (
            <div className="py-16 flex flex-col items-center gap-2 text-[#161C17]">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="text-xs font-semibold">Cargando imagen...</span>
            </div>
          )}

          {activeMeta.error && (
            <div className="p-6 text-center bg-[#0B0D0C]/90 text-red-200 text-xs rounded-xl m-4">
              {activeMeta.error}
            </div>
          )}

          {!activeMeta.loading && !activeMeta.error && (
            <div
              ref={stageRef}
              className="relative max-w-full max-h-full will-change-transform"
              style={{
                aspectRatio,
                transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
                transformOrigin: 'center center',
              }}
            >
              <canvas
                ref={displayCanvasRef}
                className={`block max-w-full max-h-[36dvh] sm:max-h-[38dvh] w-auto h-auto pointer-events-none ${
                  tool === 'pick' ? 'cursor-crosshair' : 'cursor-cell'
                }`}
              />
              <canvas
                ref={overlayCanvasRef}
                className="pointer-events-none absolute inset-0 w-full h-full"
              />
              {tool === 'pick' && activeMeta.pickPoint && activeMeta.sourceRgb && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute w-5 h-5 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.65)]"
                  style={{
                    left: `${activeMeta.pickPoint.x * 100}%`,
                    top: `${activeMeta.pickPoint.y * 100}%`,
                    transform: `translate(-50%, -50%) scale(${1 / view.scale})`,
                    backgroundColor: rgbToHex(activeMeta.sourceRgb),
                  }}
                />
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#A1A8A3]">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            {activeMeta.sourceRgb && (
              <span
                className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                style={{ backgroundColor: rgbToHex(activeMeta.sourceRgb) }}
              />
            )}
            <span className="truncate">
              {tool === 'pick'
                ? 'Tocá para elegir color · Dos dedos: zoom y mover.'
                : tool === 'protect'
                  ? 'Pintá zonas a proteger · Dos dedos: zoom y mover.'
                  : 'Borrá la protección · Dos dedos: zoom y mover.'}
            </span>
          </span>
          <button
            type="button"
            onPointerDown={() => setShowOriginal(true)}
            onPointerUp={() => setShowOriginal(false)}
            onPointerLeave={() => setShowOriginal(false)}
            onPointerCancel={() => setShowOriginal(false)}
            className="shrink-0 h-8 px-2.5 rounded-lg border border-white/12 bg-[#0B0D0C] text-[#F3F4F1] font-semibold inline-flex items-center gap-1"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Original</span>
          </button>
        </div>
      </div>

      {/* Mode buttons */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => setTool('pick')}
          className={`h-10 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            tool === 'pick'
              ? 'bg-[#F3F4F1] text-[#0B0D0C] border-[#F3F4F1]'
              : 'bg-[#0B0D0C] text-[#C3CBC5] border-white/12 hover:border-white/25'
          }`}
        >
          <Pipette className="w-3.5 h-3.5" />
          <span>Elegir color</span>
        </button>
        <button
          type="button"
          onClick={() => setTool('protect')}
          className={`h-10 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            tool === 'protect'
              ? 'bg-amber-400 text-[#0B0D0C] border-amber-400'
              : 'bg-[#0B0D0C] text-[#C3CBC5] border-white/12 hover:border-white/25'
          }`}
        >
          <Paintbrush className="w-3.5 h-3.5" />
          <span>Proteger</span>
        </button>
        <button
          type="button"
          onClick={() => setTool('erase')}
          className={`h-10 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            tool === 'erase'
              ? 'bg-white/20 text-[#F3F4F1] border-white/35'
              : 'bg-[#0B0D0C] text-[#C3CBC5] border-white/12 hover:border-white/25'
          }`}
        >
          <Eraser className="w-3.5 h-3.5" />
          <span>Borrar</span>
        </button>
      </div>

      {/* Sliders */}
      <div className="space-y-3 rounded-2xl bg-[#0B0D0C] border border-white/10 p-3.5">
        <label className="block space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#F3F4F1]">Tolerancia de tono</span>
            <span className="tabular-nums text-[#A1A8A3]">{activeMeta.tolerance}°</span>
          </div>
          <input
            type="range"
            min={6}
            max={60}
            step={1}
            value={activeMeta.tolerance}
            onPointerDown={handleToleranceDragStart}
            onPointerUp={handleToleranceCommit}
            onPointerCancel={handleToleranceCommit}
            onTouchStart={handleToleranceDragStart}
            onTouchEnd={handleToleranceCommit}
            onBlur={handleToleranceCommit}
            onKeyDown={handleToleranceDragStart}
            onKeyUp={handleToleranceCommit}
            onChange={(e) => handleToleranceChange(Number(e.target.value))}
            className="w-full accent-[#D5E0D7]"
          />
        </label>

        {tool !== 'pick' && (
          <div className="space-y-1.5 pt-2 border-t border-white/8">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F3F4F1]">Tamaño del pincel</span>
              <div className="flex items-center gap-2">
                <span className="tabular-nums text-[#A1A8A3]">{brushSize}px</span>
                {activeMeta.hasMask && (
                  <button
                    type="button"
                    onClick={handleClearMask}
                    className="text-[11px] font-semibold text-amber-300 hover:underline inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Limpiar
                  </button>
                )}
              </div>
            </div>
            <input
              type="range"
              min={8}
              max={64}
              step={2}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
        )}
      </div>

      {/* Target color swatches */}
      <div className="space-y-2.5">
        <span className="text-xs font-semibold text-[#F3F4F1] block">Color destino</span>
        <div className="grid grid-cols-3 gap-2">
          {PRODUCT_COLOR_OPTIONS.map((c) => {
            const hex = PRODUCT_COLOR_HEX[c];
            const active = !isCustomColor && targetColor === c;
            const isOriginal = Boolean(originalColor && c.toLowerCase() === originalColor.trim().toLowerCase());
            const alreadyExists = existingVariantColors.some(
              (ev) => ev.trim().toLowerCase() === c.toLowerCase()
            );
            return (
              <button
                key={c}
                type="button"
                disabled={uploadProgress.active}
                onClick={() => handleSelectTargetColor(c)}
                className={`h-10 px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors min-w-0 ${
                  active
                    ? 'border-[#F3F4F1] bg-white/12 text-[#F3F4F1]'
                    : 'border-white/10 bg-[#0B0D0C] text-[#C3CBC5] hover:border-white/25'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full border shrink-0 ${
                    isLightSwatchHex(hex) ? 'border-white/60' : 'border-white/30'
                  }`}
                  style={{ backgroundColor: hex }}
                  aria-hidden="true"
                />
                <span className="truncate flex-1 text-left">
                  {c}
                </span>
                {isOriginal ? (
                  <span className="text-[9px] text-amber-300 font-bold shrink-0">Base</span>
                ) : alreadyExists ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                ) : null}
              </button>
            );
          })}

          <button
            type="button"
            disabled={uploadProgress.active}
            onClick={handleSelectCustomTargetColor}
            className={`h-10 px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors min-w-0 ${
              isCustomColor
                ? 'border-[#F3F4F1] bg-white/12 text-[#F3F4F1]'
                : 'border-dashed border-white/25 bg-[#0B0D0C] text-[#D5E0D7] hover:border-white/45'
            }`}
          >
            <span
              className="w-4 h-4 rounded-full border border-white/40 shrink-0"
              style={{ backgroundColor: normalizeHex(customColorHex, DEFAULT_CUSTOM_COLOR_HEX) }}
              aria-hidden="true"
            />
            <span className="truncate flex-1 text-left">Otro color</span>
          </button>
        </div>

        {isCustomColor && (
          <div className="rounded-2xl border border-white/15 bg-[#0B0D0C] p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <label className="flex-1 min-w-0 space-y-1">
                <span className="text-[11px] font-semibold text-[#C3CBC5] block">
                  Nombre del color (máx. {CUSTOM_COLOR_MAX_LENGTH})
                </span>
                <input
                  type="text"
                  maxLength={CUSTOM_COLOR_MAX_LENGTH}
                  disabled={uploadProgress.active}
                  value={customColorName}
                  onChange={(e) => setCustomColorName(e.target.value)}
                  placeholder="Ej: Verde agua, Salmón..."
                  className="w-full min-w-0 h-10 px-3 rounded-xl bg-[#131614] border border-white/15 text-xs text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
                />
              </label>

              <label className="space-y-1 shrink-0">
                <span className="text-[11px] font-semibold text-[#C3CBC5] block">
                  Color (hex)
                </span>
                <div className="h-10 px-2.5 rounded-xl bg-[#131614] border border-white/15 flex items-center gap-2">
                  <input
                    type="color"
                    disabled={uploadProgress.active}
                    value={normalizeHex(customColorHex, DEFAULT_CUSTOM_COLOR_HEX)}
                    onChange={(e) => handleCustomHexChange(e.target.value)}
                    aria-label="Elegir color personalizado"
                    className="w-7 h-7 rounded-md border-0 bg-transparent cursor-pointer p-0 shrink-0"
                  />
                  <span className="text-xs font-mono text-[#F3F4F1] tabular-nums">
                    {normalizeHex(customColorHex, DEFAULT_CUSTOM_COLOR_HEX)}
                  </span>
                </div>
              </label>
            </div>
          </div>
        )}
      </div>

      {uploadError && (
        <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          {uploadError}
        </p>
      )}
      {approvedNotice && (
        <p className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {approvedNotice}
        </p>
      )}
    </BottomSheet>
  );
}
