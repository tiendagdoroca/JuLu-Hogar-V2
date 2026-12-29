import { useEffect, useState } from 'react';
import {
  Loader2,
  MessageCircle,
  RotateCcw,
  Truck,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  buildWhatsappUrl,
  hexToRgba,
  isValidHexColor,
  isValidHttpsUrl,
  isValidWhatsappInput,
  normalizeHex,
} from '../../lib/format';
import {
  SHIPPING_MAX_PRICE,
  cloneDefaultShippingRates,
  sanitizeShippingRates,
  type ShippingRates,
} from '../../lib/shippingRates';
import { readIntroCache, saveIntroCache } from '../../lib/introCache';
import {
  saveCarrierAvailabilityAdmin,
  saveStoreSettingsAdmin,
} from '../../services/storeService';
import {
  DEFAULT_STORE_SETTINGS,
  type StoreSettings,
} from '../../types/store';
import {
  ColorPickerSheet,
  ColorPickerTrigger,
} from './ColorPickerSheet';

interface SettingsTabProps {
  settings: StoreSettings;
  onSaved: (next: StoreSettings) => void;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

const DEFAULT_SWATCHES = ['#253528', '#1F2937', '#2C3E50', '#3B2F2F', '#365314', '#5B2121'];
const PRICE_COLOR_SWATCHES = ['#161C17', '#0F172A', '#253528', '#FBFBF7', '#1E3A8A'];
const OFFER_COLOR_SWATCHES = ['#C81E1E', '#DC2626', '#B91C1C', '#D97706', '#047857'];
const HERO_COLOR_SWATCHES = ['#FBFBF7', '#FFFFFF', '#D5E0D7', '#FDE68A', '#161C17'];

export function SettingsTab({ settings, onSaved, onNotify }: SettingsTabProps) {
  const [whatsappNumber, setWhatsappNumber] = useState(settings.whatsappNumber);
  const [defaultThemeColor, setDefaultThemeColor] = useState(settings.defaultThemeColor);
  const [priceColor, setPriceColor] = useState(
    settings.priceColor ?? DEFAULT_STORE_SETTINGS.priceColor ?? '#161C17'
  );
  const [offerPriceColor, setOfferPriceColor] = useState(
    settings.offerPriceColor ?? DEFAULT_STORE_SETTINGS.offerPriceColor ?? '#C81E1E'
  );
  const [heroPriceColor, setHeroPriceColor] = useState(
    settings.heroPriceColor ?? DEFAULT_STORE_SETTINGS.heroPriceColor ?? '#FBFBF7'
  );
  const [activeColorField, setActiveColorField] = useState<
    'defaultTheme' | 'price' | 'offer' | 'heroPrice' | null
  >(null);
  const [instagramUrl, setInstagramUrl] = useState(settings.instagramUrl ?? '');
  const [facebookUrl, setFacebookUrl] = useState(settings.facebookUrl ?? '');
  const [tiktokUrl, setTiktokUrl] = useState(settings.tiktokUrl ?? '');
  const [termsText, setTermsText] = useState(settings.termsText ?? '');
  const [shippingRates, setShippingRates] = useState<ShippingRates>(() =>
    sanitizeShippingRates(settings.shippingRates)
  );
  const [correoEnabled, setCorreoEnabled] = useState<boolean>(
    settings.correoEnabled !== false
  );
  const [andreaniEnabled, setAndreaniEnabled] = useState<boolean>(
    settings.andreaniEnabled !== false
  );
  const [busyCarrier, setBusyCarrier] = useState<'correoEnabled' | 'andreaniEnabled' | null>(null);
  const [confirmRestoreRates, setConfirmRestoreRates] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setWhatsappNumber(settings.whatsappNumber);
    setDefaultThemeColor(settings.defaultThemeColor);
    setPriceColor(settings.priceColor ?? DEFAULT_STORE_SETTINGS.priceColor ?? '#161C17');
    setOfferPriceColor(
      settings.offerPriceColor ?? DEFAULT_STORE_SETTINGS.offerPriceColor ?? '#C81E1E'
    );
    setHeroPriceColor(
      settings.heroPriceColor ?? DEFAULT_STORE_SETTINGS.heroPriceColor ?? '#FBFBF7'
    );
    setInstagramUrl(settings.instagramUrl ?? '');
    setFacebookUrl(settings.facebookUrl ?? '');
    setTiktokUrl(settings.tiktokUrl ?? '');
    setTermsText(settings.termsText ?? '');
    setShippingRates(sanitizeShippingRates(settings.shippingRates));
  }, [
    settings.whatsappNumber,
    settings.defaultThemeColor,
    settings.priceColor,
    settings.offerPriceColor,
    settings.heroPriceColor,
    settings.instagramUrl,
    settings.facebookUrl,
    settings.tiktokUrl,
    settings.termsText,
    settings.shippingRates,
  ]);

  useEffect(() => {
    setCorreoEnabled(settings.correoEnabled !== false);
    setAndreaniEnabled(settings.andreaniEnabled !== false);
  }, [settings.correoEnabled, settings.andreaniEnabled]);

  const handleRateChange = (
    region: keyof ShippingRates,
    rowKey: 'correo1' | 'andreani1' | 'correo2' | 'andreani2',
    channel: 'domicilio' | 'sucursal',
    rawValue: string
  ) => {
    const digits = rawValue.replace(/\D/g, '');
    let nextValue: number | null = null;
    if (digits !== '') {
      const parsed = Number.parseInt(digits, 10);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      nextValue = Math.min(SHIPPING_MAX_PRICE, parsed);
    }
    setShippingRates((prev) => ({
      ...prev,
      [region]: {
        ...prev[region],
        [rowKey]: {
          ...prev[region][rowKey],
          [channel]: nextValue,
        },
      },
    }));
  };

  const handleToggleCarrier = async (carrier: 'correoEnabled' | 'andreaniEnabled') => {
    if (busyCarrier !== null) return;
    const prevValue = carrier === 'correoEnabled' ? correoEnabled : andreaniEnabled;
    const nextValue = !prevValue;
    if (carrier === 'correoEnabled') {
      setCorreoEnabled(nextValue);
    } else {
      setAndreaniEnabled(nextValue);
    }
    setBusyCarrier(carrier);
    try {
      await saveCarrierAvailabilityAdmin(carrier, nextValue);
      onSaved({
        ...settings,
        [carrier]: nextValue,
      });
      onNotify('Cambios aplicados');
    } catch (err) {
      if (carrier === 'correoEnabled') {
        setCorreoEnabled(prevValue);
      } else {
        setAndreaniEnabled(prevValue);
      }
      console.error('Error al actualizar disponibilidad de correo:', err);
      onNotify(
        `No se pudo actualizar ${carrier === 'correoEnabled' ? 'Correo Argentino' : 'Andreani'}.`,
        'error'
      );
    } finally {
      setBusyCarrier(null);
    }
  };

  const handleRestoreDefaultRates = () => {
    setShippingRates((prev) => ({
      ...prev,
      misiones: cloneDefaultShippingRates().misiones,
    }));
    setConfirmRestoreRates(false);
    onNotify('Valores por defecto cargados para Misiones. Guardá los cambios para aplicar.');
  };

  const previewUrl = buildWhatsappUrl(
    whatsappNumber,
    'Hola, prueba de contacto desde JU LU HOGAR.'
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidWhatsappInput(whatsappNumber)) {
      onNotify('Ingresá un número de WhatsApp válido.', 'error');
      return;
    }
    if (!isValidHexColor(defaultThemeColor)) {
      onNotify('Ingresá un color hexadecimal válido (ej. #253528).', 'error');
      return;
    }
    if (!isValidHexColor(priceColor)) {
      onNotify('Ingresá un color de precio hexadecimal válido.', 'error');
      return;
    }
    if (!isValidHexColor(offerPriceColor)) {
      onNotify('Ingresá un color de oferta hexadecimal válido.', 'error');
      return;
    }
    if (!isValidHexColor(heroPriceColor)) {
      onNotify('Ingresá un color de precio en portada hexadecimal válido.', 'error');
      return;
    }
    const cleanIg = instagramUrl.trim();
    const cleanFb = facebookUrl.trim();
    const cleanTt = tiktokUrl.trim();
    if (cleanIg && !isValidHttpsUrl(cleanIg)) {
      onNotify('La URL de Instagram debe comenzar con https://.', 'error');
      return;
    }
    if (cleanFb && !isValidHttpsUrl(cleanFb)) {
      onNotify('La URL de Facebook debe comenzar con https://.', 'error');
      return;
    }
    if (cleanTt && !isValidHttpsUrl(cleanTt)) {
      onNotify('La URL de TikTok debe comenzar con https://.', 'error');
      return;
    }

    setSaving(true);
    try {
      const nextForSave: StoreSettings = {
        whatsappNumber: whatsappNumber.trim(),
        defaultThemeColor: normalizeHex(defaultThemeColor),
        priceColor: normalizeHex(priceColor, DEFAULT_STORE_SETTINGS.priceColor ?? '#161C17'),
        offerPriceColor: normalizeHex(
          offerPriceColor,
          DEFAULT_STORE_SETTINGS.offerPriceColor ?? '#C81E1E'
        ),
        heroPriceColor: normalizeHex(
          heroPriceColor,
          DEFAULT_STORE_SETTINGS.heroPriceColor ?? '#FBFBF7'
        ),
        heroAccentColor:
          settings.heroAccentColor ?? DEFAULT_STORE_SETTINGS.heroAccentColor ?? '#FBFBF7',
        introImageUrl: settings.introImageUrl ?? '',
        introSpinFrames: settings.introSpinFrames ?? [],
        instagramUrl: cleanIg,
        facebookUrl: cleanFb,
        tiktokUrl: cleanTt,
        termsText: termsText.slice(0, FIELD_LIMITS.termsText),
        shippingRates,
      };
      await saveStoreSettingsAdmin(nextForSave);
      const next: StoreSettings = {
        ...nextForSave,
        correoEnabled: settings.correoEnabled !== false,
        andreaniEnabled: settings.andreaniEnabled !== false,
        ...(settings.sellerPickup !== undefined ? { sellerPickup: settings.sellerPickup } : {}),
      };
      onSaved(next);

      const prevCache = readIntroCache();
      saveIntroCache({
        themeColor: next.defaultThemeColor,
        imageUrl: prevCache.imageUrl,
        viewUrls: prevCache.viewUrls,
        spinFrameUrls: prevCache.spinFrameUrls,
        alt: prevCache.alt || 'JU LU HOGAR',
      });

      onNotify('Cambios aplicados');
    } catch (err) {
      console.error('Error al guardar configuración:', err);
      let errorDetail = 'desconocido';
      if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' && err.code) {
        errorDetail = err.code;
      } else if (err instanceof Error && err.message) {
        try {
          const parsed = JSON.parse(err.message) as { code?: unknown; error?: unknown };
          if (typeof parsed.code === 'string' && parsed.code) {
            errorDetail = parsed.code;
          } else if (typeof parsed.error === 'string' && parsed.error) {
            errorDetail = parsed.error;
          } else {
            errorDetail = err.message;
          }
        } catch {
          errorDetail = err.message;
        }
      }
      onNotify(`No se pudo guardar la configuración (${errorDetail}).`, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="max-w-2xl rounded-2xl border border-white/10 bg-[#131614] p-5 sm:p-6 space-y-6"
    >
      {/* WhatsApp */}
      <div className="space-y-2">
        <label htmlFor="wa-input" className="text-sm font-semibold text-[#F3F4F1] block">
          Número de WhatsApp
        </label>
        <input
          id="wa-input"
          type="tel"
          maxLength={FIELD_LIMITS.whatsappNumber}
          value={whatsappNumber}
          onChange={(e) => setWhatsappNumber(e.target.value)}
          placeholder="+54 9 376 0000000"
          className="w-full h-11 px-4 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm tabular-nums text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
        />
        <p className="text-xs text-[#A1A8A3]">
          Incluí código de país y área para que el botón de consulta abra WhatsApp correctamente.
        </p>
        {previewUrl && (
          <a
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D5E0D7] hover:underline pt-1"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Probar enlace de WhatsApp</span>
          </a>
        )}
      </div>

      {/* Default theme color */}
      <div className="space-y-3 pt-4 border-t border-white/8">
        <label htmlFor="theme-hex-input" className="text-sm font-semibold text-[#F3F4F1] block">
          Color principal por defecto
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <ColorPickerTrigger
            id="theme-hex-input"
            value={defaultThemeColor}
            ariaLabel="Selector de color principal"
            onClick={() => setActiveColorField('defaultTheme')}
          />
          <div className="flex items-center gap-1.5 flex-wrap">
            {DEFAULT_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setDefaultThemeColor(swatch)}
                aria-label={`Color ${swatch}`}
                className={`w-7 h-7 rounded-full border transition-transform hover:scale-110 ${
                  normalizeHex(defaultThemeColor) === swatch
                    ? 'border-white scale-110'
                    : 'border-white/20'
                }`}
                style={{ backgroundColor: swatch }}
              />
            ))}
          </div>
        </div>

        <div
          className="h-20 rounded-2xl border border-white/10 flex items-center justify-center"
          style={{
            background: `radial-gradient(circle at 50% 0%, ${hexToRgba(defaultThemeColor, 0.55)}, #0B0D0C 78%)`,
          }}
        >
          <span className="font-display text-lg font-bold text-[#F3F4F1]">
            JU LU HOGAR
          </span>
        </div>
      </div>

      {/* Price & Offer Colors */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-white/8">
        <div className="space-y-2.5">
          <label htmlFor="price-color-input" className="text-sm font-semibold text-[#F3F4F1] block">
            Color de precio
          </label>
          <div className="flex items-center gap-2.5">
            <ColorPickerTrigger
              id="price-color-input"
              value={priceColor}
              fallback="#161C17"
              ariaLabel="Selector de color de precio"
              onClick={() => setActiveColorField('price')}
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {PRICE_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setPriceColor(swatch)}
                aria-label={`Color de precio ${swatch}`}
                className={`w-6 h-6 rounded-full border transition-transform hover:scale-110 ${
                  normalizeHex(priceColor, '#161C17') === swatch
                    ? 'border-white scale-110'
                    : 'border-white/25'
                }`}
                style={{ backgroundColor: swatch }}
              />
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <label htmlFor="offer-color-input" className="text-sm font-semibold text-[#F3F4F1] block">
            Color de oferta
          </label>
          <div className="flex items-center gap-2.5">
            <ColorPickerTrigger
              id="offer-color-input"
              value={offerPriceColor}
              fallback="#C81E1E"
              ariaLabel="Selector de color de oferta"
              onClick={() => setActiveColorField('offer')}
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {OFFER_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setOfferPriceColor(swatch)}
                aria-label={`Color de oferta ${swatch}`}
                className={`w-6 h-6 rounded-full border transition-transform hover:scale-110 ${
                  normalizeHex(offerPriceColor, '#C81E1E') === swatch
                    ? 'border-white scale-110'
                    : 'border-white/25'
                }`}
                style={{ backgroundColor: swatch }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Hero Price Color */}
      <div className="space-y-4 pt-4 border-t border-white/8">
        <div className="space-y-2.5">
          <label htmlFor="hero-price-color-input" className="text-sm font-semibold text-[#F3F4F1] block">
            Color de precio en portada
          </label>
          <div className="flex items-center gap-2.5">
            <ColorPickerTrigger
              id="hero-price-color-input"
              value={heroPriceColor}
              fallback="#FBFBF7"
              ariaLabel="Selector de color de precio en portada"
              onClick={() => setActiveColorField('heroPrice')}
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {HERO_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setHeroPriceColor(swatch)}
                aria-label={`Color de precio en portada ${swatch}`}
                className={`w-6 h-6 rounded-full border transition-transform hover:scale-110 ${
                  normalizeHex(heroPriceColor, '#FBFBF7') === swatch
                    ? 'border-white scale-110'
                    : 'border-white/25'
                }`}
                style={{ backgroundColor: swatch }}
              />
            ))}
          </div>
        </div>

        {/* Live Hero Price Preview over defaultThemeColor */}
        <div
          className="rounded-2xl border border-white/10 px-5 py-4 flex items-center justify-between gap-4"
          style={{ backgroundColor: normalizeHex(defaultThemeColor) }}
        >
          <span
            className="font-display text-3xl font-extrabold leading-none tabular-nums whitespace-nowrap"
            style={{ color: normalizeHex(heroPriceColor, '#FBFBF7') }}
          >
            $ 89.900
          </span>
          <span className="text-xs font-medium text-[#FBFBF7]/75">
            Precio en portada
          </span>
        </div>
      </div>

      {/* Shipping Rates */}
      <div className="space-y-4 pt-4 border-t border-white/8">
        <div className="space-y-1">
          <span className="text-sm font-semibold text-[#F3F4F1] inline-flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#A1A8A3]" />
            <span>Tarifas y medios de envío</span>
          </span>
          <p className="text-xs text-[#A1A8A3]">
            Activá o desactivá cada correo por separado (se guarda al instante) y editá sus tarifas para Misiones.
          </p>
        </div>

        {/* Carrier Toggles */}
        <div className="rounded-2xl border border-white/10 bg-[#0B0D0C] divide-y divide-white/8">
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#F3F4F1]">Correo Argentino</p>
              <p className="text-xs text-[#A1A8A3]">
                {correoEnabled
                  ? 'Habilitado: se muestra en el carrito para envío a domicilio y a sucursal'
                  : 'Deshabilitado: se oculta en el carrito tanto a domicilio como a sucursal'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              disabled={busyCarrier !== null}
              aria-checked={correoEnabled}
              aria-label="Activar Correo Argentino"
              onClick={() => void handleToggleCarrier('correoEnabled')}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-60 disabled:cursor-wait ${
                correoEnabled
                  ? 'bg-emerald-500 border-emerald-400'
                  : 'bg-white/10 border-white/15'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  correoEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#F3F4F1]">Andreani</p>
              <p className="text-xs text-[#A1A8A3]">
                {andreaniEnabled
                  ? 'Habilitado: se muestra en el carrito para envío a domicilio y a sucursal'
                  : 'Deshabilitado: se oculta en el carrito tanto a domicilio como a sucursal'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              disabled={busyCarrier !== null}
              aria-checked={andreaniEnabled}
              aria-label="Activar Andreani"
              onClick={() => void handleToggleCarrier('andreaniEnabled')}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-60 disabled:cursor-wait ${
                andreaniEnabled
                  ? 'bg-emerald-500 border-emerald-400'
                  : 'bg-white/10 border-white/15'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  andreaniEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        <p className="text-xs font-semibold text-[#D5E0D7]">Tarifas para Misiones</p>

        {/* Pair Cards (Misiones only) */}
        {(() => {
          const region: keyof ShippingRates = 'misiones';
          const regionLabel = 'Misiones';
          const pairCards = [
            {
              title: '1 unidad',
              carriers: [
                { key: 'correo1' as const, label: 'Correo Argentino' },
                { key: 'andreani1' as const, label: 'Andreani' },
              ],
            },
            {
              title: '2 unidades',
              carriers: [
                { key: 'correo2' as const, label: 'Correo Argentino' },
                { key: 'andreani2' as const, label: 'Andreani' },
              ],
            },
          ];

          return (
            <div className="space-y-3">
              {pairCards.map((card) => (
                <div
                  key={`${region}-${card.title}`}
                  className="rounded-2xl border border-white/10 bg-[#0B0D0C] p-4 space-y-4"
                >
                  <h4 className="text-sm font-bold text-[#F3F4F1]">{card.title}</h4>

                  <div className="space-y-3.5">
                    {card.carriers.map((carrier, idx) => {
                      const entry = shippingRates[region][carrier.key];
                      const hasDomicilio = entry.domicilio !== null;
                      const hasSucursal = entry.sucursal !== null;
                      const isCarrierActive = carrier.key.startsWith('correo')
                        ? correoEnabled
                        : andreaniEnabled;
                      return (
                        <div
                          key={carrier.key}
                          className={`space-y-2 transition-opacity ${
                            idx > 0 ? 'pt-3.5 border-t border-white/8' : ''
                          } ${isCarrierActive ? '' : 'opacity-50'}`}
                        >
                          <p className="text-xs font-semibold text-[#D5E0D7]">
                            {carrier.label}{' '}
                            {!isCarrierActive && (
                              <span className="text-[#A1A8A3] font-normal">(Desactivado)</span>
                            )}
                          </p>
                          <div className="grid grid-cols-2 gap-3">
                            <label className="space-y-1 min-w-0">
                              <span className="block text-[11px] font-medium text-[#A1A8A3]">
                                A domicilio
                              </span>
                              <div className="relative flex items-center">
                                {hasDomicilio && (
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none select-none absolute left-3 text-sm text-[#A1A8A3] tabular-nums"
                                  >
                                    $
                                  </span>
                                )}
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  aria-label={`${regionLabel} ${card.title} ${carrier.label} a domicilio`}
                                  value={hasDomicilio ? String(entry.domicilio) : ''}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) =>
                                    handleRateChange(
                                      region,
                                      carrier.key,
                                      'domicilio',
                                      e.target.value
                                    )
                                  }
                                  placeholder="A cotizar"
                                  className={`w-full h-11 rounded-xl bg-[#131614] border border-white/12 text-sm tabular-nums text-[#F3F4F1] placeholder:text-[#A1A8A3]/55 ${
                                    hasDomicilio ? 'pl-7 pr-3' : 'px-3'
                                  }`}
                                />
                              </div>
                            </label>

                            <label className="space-y-1 min-w-0">
                              <span className="block text-[11px] font-medium text-[#A1A8A3]">
                                A sucursal
                              </span>
                              <div className="relative flex items-center">
                                {hasSucursal && (
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none select-none absolute left-3 text-sm text-[#A1A8A3] tabular-nums"
                                  >
                                    $
                                  </span>
                                )}
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  aria-label={`${regionLabel} ${card.title} ${carrier.label} a sucursal`}
                                  value={hasSucursal ? String(entry.sucursal) : ''}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) =>
                                    handleRateChange(
                                      region,
                                      carrier.key,
                                      'sucursal',
                                      e.target.value
                                    )
                                  }
                                  placeholder="A cotizar"
                                  className={`w-full h-11 rounded-xl bg-[#131614] border border-white/12 text-sm tabular-nums text-[#F3F4F1] placeholder:text-[#A1A8A3]/55 ${
                                    hasSucursal ? 'pl-7 pr-3' : 'px-3'
                                  }`}
                                />
                              </div>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        <div className="space-y-2.5 pt-0.5">
          <p className="text-xs text-[#A1A8A3]">
            Si dejás un campo vacío, en el carrito se muestra como “A cotizar”. Correo Argentino y Andreani están disponibles para 1 o 2 unidades en Misiones. Para 3 unidades o más se ofrecen las otras opciones de entrega disponibles.
          </p>

          {confirmRestoreRates ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#D5E0D7]">¿Restaurar valores por defecto?</span>
              <button
                type="button"
                onClick={handleRestoreDefaultRates}
                className="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-200 font-semibold transition-colors"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestoreRates(false)}
                className="px-2 py-1 text-[#A1A8A3] hover:text-[#F3F4F1] transition-colors"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmRestoreRates(true)}
              className="inline-flex items-center gap-1.5 text-xs text-[#A1A8A3] hover:text-[#F3F4F1] underline underline-offset-4 decoration-white/25 hover:decoration-white/60 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Valores por defecto</span>
            </button>
          )}
        </div>
      </div>

      {/* Social Links */}
      <div className="space-y-4 pt-4 border-t border-white/8">
        <div className="space-y-0.5">
          <span className="text-sm font-semibold text-[#F3F4F1] block">
            Redes sociales
          </span>
          <p className="text-xs text-[#A1A8A3]">
            Solo enlaces que comiencen con https://. Las redes vacías se ocultan en el perfil.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3.5">
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-[#C3CBC5]">Instagram</span>
            <input
              type="url"
              maxLength={FIELD_LIMITS.imageUrl}
              value={instagramUrl}
              onChange={(e) => setInstagramUrl(e.target.value)}
              placeholder="https://instagram.com/tuusuario"
              className="w-full h-11 px-4 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-[#C3CBC5]">Facebook</span>
            <input
              type="url"
              maxLength={FIELD_LIMITS.imageUrl}
              value={facebookUrl}
              onChange={(e) => setFacebookUrl(e.target.value)}
              placeholder="https://facebook.com/tupagina"
              className="w-full h-11 px-4 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-[#C3CBC5]">TikTok</span>
            <input
              type="url"
              maxLength={FIELD_LIMITS.imageUrl}
              value={tiktokUrl}
              onChange={(e) => setTiktokUrl(e.target.value)}
              placeholder="https://tiktok.com/@tuusuario"
              className="w-full h-11 px-4 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
            />
          </label>
        </div>
      </div>

      {/* Terms and Conditions */}
      <div className="space-y-2 pt-4 border-t border-white/8">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="terms-input" className="text-sm font-semibold text-[#F3F4F1] block">
            Términos y condiciones
          </label>
          <span className="text-xs text-[#A1A8A3] tabular-nums">
            {termsText.length}/{FIELD_LIMITS.termsText}
          </span>
        </div>
        <textarea
          id="terms-input"
          rows={6}
          maxLength={FIELD_LIMITS.termsText}
          value={termsText}
          onChange={(e) => setTermsText(e.target.value)}
          placeholder="Escribí las condiciones de compra, envíos y cambios..."
          className="w-full p-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60 resize-y"
        />
      </div>

      <div className="pt-2">
        <button
          type="submit"
          disabled={saving}
          className="px-6 py-2.5 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-2"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Guardar configuración</span>
        </button>
      </div>

      <ColorPickerSheet
        open={activeColorField !== null}
        onClose={() => setActiveColorField(null)}
        title={
          activeColorField === 'price'
            ? 'Color de precio'
            : activeColorField === 'offer'
              ? 'Color de oferta'
              : activeColorField === 'heroPrice'
                ? 'Color de precio en portada'
                : 'Color principal por defecto'
        }
        value={
          activeColorField === 'price'
            ? priceColor
            : activeColorField === 'offer'
              ? offerPriceColor
              : activeColorField === 'heroPrice'
                ? heroPriceColor
                : defaultThemeColor
        }
        fallback={
          activeColorField === 'price'
            ? '#161C17'
            : activeColorField === 'offer'
              ? '#C81E1E'
              : activeColorField === 'heroPrice'
                ? '#FBFBF7'
                : '#253528'
        }
        previewMode={
          activeColorField === 'price' || activeColorField === 'heroPrice'
            ? 'price'
            : activeColorField === 'offer'
              ? 'offer'
              : 'background'
        }
        previewBackgroundColor={
          activeColorField === 'heroPrice' ? normalizeHex(defaultThemeColor) : undefined
        }
        onApply={(hex) => {
          if (activeColorField === 'price') {
            setPriceColor(hex);
          } else if (activeColorField === 'offer') {
            setOfferPriceColor(hex);
          } else if (activeColorField === 'heroPrice') {
            setHeroPriceColor(hex);
          } else if (activeColorField === 'defaultTheme') {
            setDefaultThemeColor(hex);
          }
        }}
        zIndexClass="z-[90]"
      />
    </form>
  );
}
