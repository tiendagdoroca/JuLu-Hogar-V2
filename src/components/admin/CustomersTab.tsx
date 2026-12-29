import { useMemo, useState } from 'react';
import { Loader2, Search, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { setUserActiveAdmin } from '../../services/storeService';
import { ADMIN_EMAIL, type UserProfile } from '../../types/store';

interface CustomersTabProps {
  users: UserProfile[];
  onRefresh: () => Promise<void>;
  onNotify: (text: string, tone?: 'ok' | 'error') => void;
}

export function CustomersTab({ users, onRefresh, onNotify }: CustomersTabProps) {
  const [search, setSearch] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
    );
  }, [search, users]);

  const handleToggleActive = async (target: UserProfile) => {
    if (target.email.toLowerCase() === ADMIN_EMAIL) return;
    setBusyUid(target.uid);
    try {
      await setUserActiveAdmin(target.uid, !target.active);
      await onRefresh();
      onNotify(
        !target.active
          ? `Cuenta habilitada: ${target.email}`
          : `Cuenta pausada: ${target.email}`
      );
    } catch {
      onNotify('No se pudo actualizar el estado de la cuenta.', 'error');
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search className="w-4 h-4 text-[#A1A8A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente por nombre o correo..."
            className="w-full h-11 pl-10 pr-4 rounded-full bg-[#131614] border border-white/10 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/70"
          />
        </div>
        <p className="text-xs text-[#A1A8A3]">
          Administrador único: <strong className="text-[#F3F4F1]">{ADMIN_EMAIL}</strong>
        </p>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/8 bg-[#131614] py-16 text-center text-sm text-[#A1A8A3]">
          Todavía no hay clientes registrados.
        </div>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-[#131614] divide-y divide-white/8 overflow-hidden">
          {filtered.map((profile) => {
            const isOwnerAdmin = profile.email.toLowerCase() === ADMIN_EMAIL;
            const isBusy = busyUid === profile.uid;

            return (
              <div
                key={profile.uid}
                className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <p className="font-display text-sm sm:text-base font-semibold text-[#F3F4F1] truncate">
                      {profile.displayName}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        isOwnerAdmin
                          ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                          : 'border-white/15 bg-white/6 text-[#C3CBC5]'
                      }`}
                    >
                      {isOwnerAdmin && <ShieldCheck className="w-3 h-3" />}
                      {isOwnerAdmin ? 'Admin' : 'Cliente'}
                    </span>
                  </div>
                  <p className="text-xs text-[#A1A8A3] truncate">{profile.email}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-[#A1A8A3]">
                    {profile.active ? 'Activo' : 'Pausado'}
                  </span>
                  {!isOwnerAdmin && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleActive(profile)}
                      className={`h-9 px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${
                        profile.active
                          ? 'border-white/15 bg-white/5 text-[#C3CBC5] hover:bg-red-500/15 hover:text-red-200'
                          : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : profile.active ? (
                        <UserX className="w-3.5 h-3.5" />
                      ) : (
                        <UserCheck className="w-3.5 h-3.5" />
                      )}
                      <span>{profile.active ? 'Pausar' : 'Activar'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
