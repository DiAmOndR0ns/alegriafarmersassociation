import React, { useMemo, useState } from 'react';
import {
  Announcement,
  AssociationAchievement,
  AssociationActivity,
  FinancialTransaction,
  IgpExpense,
  IgpProjectHandler,
  IgpSale,
  InventoryItem,
  LivestockIgpState,
  Meeting,
  Member,
  OrganizationFund,
  Product,
  Resolution,
  User,
} from '../types';
import PermanentDeleteModal from './PermanentDeleteModal';
import { Archive, ArchiveRestore, Lock, Search, ShieldAlert, Trash2, X } from 'lucide-react';

type VaultEntityKey =
  | 'member'
  | 'user'
  | 'meeting'
  | 'resolution'
  | 'fund'
  | 'transaction'
  | 'announcement'
  | 'activity'
  | 'achievement'
  | 'product'
  | 'inventory'
  | 'igp_expense'
  | 'igp_sale'
  | 'igp_handler';

interface VaultItem {
  key: string;
  entity: VaultEntityKey;
  entityLabel: string;
  id: string;
  title: string;
  subtitle: string;
  archivedDate?: string;
  archivedBy?: string;
  archiveReason?: string;
  protectedReason?: string;
  cascadeWarning?: string;
}

export interface ArchiveVaultModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: Member[];
  users: User[];
  meetings: Meeting[];
  resolutions: Resolution[];
  funds: OrganizationFund[];
  transactions: FinancialTransaction[];
  announcements: Announcement[];
  activities: AssociationActivity[];
  achievements: AssociationAchievement[];
  products: Product[];
  inventory: InventoryItem[];
  livestockIgp?: LivestockIgpState;
  onRestore: (entity: VaultEntityKey, id: string) => void;
  onPermanentDelete: (entity: VaultEntityKey, id: string, reason: string) => void;
}

export function countArchivedRecords(data: {
  members: Member[];
  users: User[];
  meetings: Meeting[];
  resolutions: Resolution[];
  funds: OrganizationFund[];
  transactions: FinancialTransaction[];
  announcements: Announcement[];
  activities: AssociationActivity[];
  achievements: AssociationAchievement[];
  products: Product[];
  inventory: InventoryItem[];
  livestockIgp?: LivestockIgpState;
}): number {
  return (
    data.members.filter((x) => x.isArchived).length +
    data.users.filter((x) => x.isArchived).length +
    data.meetings.filter((x) => x.isArchived).length +
    data.resolutions.filter((x) => x.isArchived).length +
    data.funds.filter((x) => x.isArchived).length +
    data.transactions.filter((x) => x.isArchived).length +
    data.announcements.filter((x) => x.isArchived).length +
    data.activities.filter((x) => x.isArchived).length +
    data.achievements.filter((x) => x.isArchived).length +
    data.products.filter((x) => x.isArchived).length +
    data.inventory.filter((x) => x.isArchived).length +
    (data.livestockIgp?.expenses || []).filter((x) => x.isArchived).length +
    (data.livestockIgp?.sales || []).filter((x) => x.isArchived).length +
    (data.livestockIgp?.projectHandlers || []).filter((x) => x.isArchived).length
  );
}

export default function ArchiveVaultModal({
  isOpen,
  onClose,
  members,
  users,
  meetings,
  resolutions,
  funds,
  transactions,
  announcements,
  activities,
  achievements,
  products,
  inventory,
  livestockIgp,
  onRestore,
  onPermanentDelete,
}: ArchiveVaultModalProps) {
  const [selectedCategory, setSelectedCategory] = useState<'all' | VaultEntityKey>('all');
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<VaultItem | null>(null);

  const closedYears = useMemo(
    () => new Set<number>((livestockIgp?.closedYears || []).map(Number)),
    [livestockIgp?.closedYears]
  );

  const items = useMemo<VaultItem[]>(() => {
    const list: VaultItem[] = [];

    members
      .filter((m) => m.isArchived)
      .forEach((m) =>
        list.push({
          key: `member:${m.id}`,
          entity: 'member',
          entityLabel: 'Member',
          id: m.id,
          title: m.name,
          subtitle: `${m.memberIdNumber || 'No ID'} • ${m.farmLocation}`,
          archivedDate: m.archivedDate,
          archivedBy: m.archivedBy,
          archiveReason: m.archiveReason,
          cascadeWarning:
            'Permanently deleting this member also removes any linked plain Member login account and their membership payment rows from PostgreSQL.',
        })
      );

    users
      .filter((u) => u.isArchived)
      .forEach((u) =>
        list.push({
          key: `user:${u.id}`,
          entity: 'user',
          entityLabel: 'User Account',
          id: u.id,
          title: `${u.name} (@${u.username})`,
          subtitle: `Role: ${u.role.replace(/_/g, ' ')}`,
          archivedDate: u.archivedDate,
          archivedBy: u.archivedBy,
          archiveReason: u.archiveReason,
          cascadeWarning:
            'Permanently deleting this account revokes credentials and cannot be recovered.',
        })
      );

    meetings
      .filter((m) => m.isArchived)
      .forEach((m) =>
        list.push({
          key: `meeting:${m.id}`,
          entity: 'meeting',
          entityLabel: 'Meeting',
          id: m.id,
          title: m.title,
          subtitle: `${m.date} • ${m.location}`,
          archivedDate: m.archivedDate,
          archivedBy: m.archivedBy,
          archiveReason: m.archiveReason,
        })
      );

    resolutions
      .filter((r) => r.isArchived)
      .forEach((r) =>
        list.push({
          key: `resolution:${r.id}`,
          entity: 'resolution',
          entityLabel: 'Resolution',
          id: r.id,
          title: `${r.resolutionNumber}: ${r.title}`,
          subtitle: `${r.dateAgreed} • ${r.status}`,
          archivedDate: r.archivedDate,
          archivedBy: r.archivedBy,
          archiveReason: r.archiveReason,
        })
      );

    funds
      .filter((f) => f.isArchived)
      .forEach((f) => {
        const hasBalance = Math.abs(Number(f.currentBalance || 0)) > 0.005;
        list.push({
          key: `fund:${f.id}`,
          entity: 'fund',
          entityLabel: 'Organization Fund',
          id: f.id,
          title: `${f.code} — ${f.name}`,
          subtitle: `Balance: PHP ${Number(f.currentBalance || 0).toLocaleString()}`,
          archivedDate: f.archivedDate,
          archivedBy: f.archivedBy,
          archiveReason: f.archiveReason,
          protectedReason: hasBalance
            ? 'Archive-Only: Funds with a non-zero balance cannot be permanently deleted.'
            : undefined,
        });
      });

    transactions
      .filter((t) => t.isArchived)
      .forEach((t) => {
        const isLockedFinancial =
          t.auditedStatus === 'Audited' || t.presidentApprovalStatus === 'Approved';
        list.push({
          key: `transaction:${t.id}`,
          entity: 'transaction',
          entityLabel: 'Financial Transaction',
          id: t.id,
          title: `${t.description} (PHP ${t.amount.toLocaleString()})`,
          subtitle: `${t.date} • ${t.type.toUpperCase()} • ${t.auditedStatus}`,
          archivedDate: t.archivedDate,
          archivedBy: t.archivedBy,
          archiveReason: t.archiveReason,
          protectedReason: isLockedFinancial
            ? 'Archive-Only: Audited or President-approved financial transactions are permanently retained for audit integrity.'
            : undefined,
        });
      });

    announcements
      .filter((a) => a.isArchived)
      .forEach((a) =>
        list.push({
          key: `announcement:${a.id}`,
          entity: 'announcement',
          entityLabel: 'Announcement',
          id: a.id,
          title: a.title,
          subtitle: `${a.category} • Posted ${a.datePosted}`,
          archivedDate: a.archivedDate,
          archivedBy: a.archivedBy,
          archiveReason: a.archiveReason,
        })
      );

    activities
      .filter((a) => a.isArchived)
      .forEach((a) =>
        list.push({
          key: `activity:${a.id}`,
          entity: 'activity',
          entityLabel: 'Activity',
          id: a.id,
          title: a.title,
          subtitle: `${a.scheduledDate} • ${a.location}`,
          archivedDate: a.archivedDate,
          archivedBy: a.archivedBy,
          archiveReason: a.archiveReason,
        })
      );

    achievements
      .filter((a) => a.isArchived)
      .forEach((a) =>
        list.push({
          key: `achievement:${a.id}`,
          entity: 'achievement',
          entityLabel: 'Achievement',
          id: a.id,
          title: a.title,
          subtitle: `Year ${a.year}`,
          archivedDate: a.archivedDate,
          archivedBy: a.archivedBy,
          archiveReason: a.archiveReason,
        })
      );

    products
      .filter((p) => p.isArchived)
      .forEach((p) =>
        list.push({
          key: `product:${p.id}`,
          entity: 'product',
          entityLabel: 'Product',
          id: p.id,
          title: p.name,
          subtitle: `${p.category} • PHP ${p.price.toLocaleString()}`,
          archivedDate: p.archivedDate,
          archivedBy: p.archivedBy,
          archiveReason: p.archiveReason,
        })
      );

    inventory
      .filter((i) => i.isArchived)
      .forEach((i) =>
        list.push({
          key: `inventory:${i.id}`,
          entity: 'inventory',
          entityLabel: 'Inventory Item',
          id: i.id,
          title: i.name,
          subtitle: `${i.quantity} ${i.unit} • ${i.category}`,
          archivedDate: i.archivedDate,
          archivedBy: i.archivedBy,
          archiveReason: i.archiveReason,
        })
      );

    (livestockIgp?.expenses || [])
      .filter((e: IgpExpense) => e.isArchived)
      .forEach((e: IgpExpense) => {
        const yr = Number(String(e.date || '').slice(0, 4));
        const isClosed = closedYears.has(yr);
        list.push({
          key: `igp_expense:${e.id}`,
          entity: 'igp_expense',
          entityLabel: 'IGP Expense',
          id: e.id,
          title: `${e.category} — PHP ${e.amount.toLocaleString()}`,
          subtitle: `${e.date} • ${e.produce || 'IGP'}`,
          archivedDate: e.archivedDate,
          archivedBy: e.archivedBy,
          archiveReason: e.archiveReason,
          protectedReason: isClosed
            ? `Archive-Only: ${yr} IGP books are closed and permanently protected.`
            : undefined,
        });
      });

    (livestockIgp?.sales || [])
      .filter((s: IgpSale) => s.isArchived)
      .forEach((s: IgpSale) => {
        const yr = Number(String(s.date || '').slice(0, 4));
        const isClosed = closedYears.has(yr);
        list.push({
          key: `igp_sale:${s.id}`,
          entity: 'igp_sale',
          entityLabel: 'IGP Sale',
          id: s.id,
          title: `${s.produce || 'IGP'} Sale — PHP ${s.revenue.toLocaleString()}`,
          subtitle: `${s.date} • Qty ${s.quantity}`,
          archivedDate: s.archivedDate,
          archivedBy: s.archivedBy,
          archiveReason: s.archiveReason,
          protectedReason: isClosed
            ? `Archive-Only: ${yr} IGP books are closed and permanently protected.`
            : undefined,
        });
      });

    (livestockIgp?.projectHandlers || [])
      .filter((h: IgpProjectHandler) => h.isArchived)
      .forEach((h: IgpProjectHandler) =>
        list.push({
          key: `igp_handler:${h.id}`,
          entity: 'igp_handler',
          entityLabel: 'IGP Handler',
          id: h.id,
          title: h.memberName,
          subtitle: `${h.produce} • ${h.roleLabel || 'Handler'}`,
          archivedDate: h.archivedDate,
          archivedBy: h.archivedBy,
          archiveReason: h.archiveReason,
        })
      );

    return list.sort((a, b) => (b.archivedDate || '').localeCompare(a.archivedDate || ''));
  }, [
    members,
    users,
    meetings,
    resolutions,
    funds,
    transactions,
    announcements,
    activities,
    achievements,
    products,
    inventory,
    livestockIgp,
    closedYears,
  ]);

  if (!isOpen) return null;

  const filtered = items.filter((item) => {
    if (selectedCategory !== 'all' && item.entity !== selectedCategory) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q) ||
      item.entityLabel.toLowerCase().includes(q) ||
      (item.archiveReason || '').toLowerCase().includes(q)
    );
  });

  const presentCategories = Array.from(new Set(items.map((i) => i.entity)));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-vault-title"
    >
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[88dvh] flex flex-col shadow-2xl border-2 border-[#1B4332] overflow-hidden text-slate-800">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-[#1B4332] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5 text-amber-200" />
            </div>
            <div className="min-w-0">
              <h3 id="archive-vault-title" className="text-base sm:text-lg font-black text-white truncate">
                President Archive Vault ({items.length})
              </h3>
              <p className="text-[11px] text-[#D8F3DC]">
                Review, restore, or permanently purge archived association records. Audited financial &amp; closed-year records remain archive-only.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Archive Vault"
            className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="p-4 bg-[#FAF8F5] border-b border-slate-200 space-y-3 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search archived records by name, type, or archive reason..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-[#1B4332]"
            />
          </div>
          {presentCategories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-[#1B4332] text-white'
                    : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                }`}
              >
                All ({items.length})
              </button>
              {presentCategories.map((cat) => {
                const count = items.filter((i) => i.entity === cat).length;
                const label = items.find((i) => i.entity === cat)?.entityLabel || cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-amber-700 text-white'
                        : 'bg-white text-slate-700 border border-slate-300 hover:bg-amber-50'
                    }`}
                  >
                    {label} ({count})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-white">
          {filtered.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Archive className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">No archived records found</p>
              <p className="text-xs text-slate-500">
                When officers archive records instead of deleting them, they appear safely here for review and recovery.
              </p>
            </div>
          ) : (
            filtered.map((item) => (
              <div
                key={item.key}
                className="p-3.5 rounded-2xl border border-amber-200 bg-[#FAF8F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1 text-left">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 border border-amber-300">
                      {item.entityLabel}
                    </span>
                    {item.protectedReason && (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700"
                        title={item.protectedReason}
                      >
                        <Lock className="w-2.5 h-2.5" />
                        <span>Archive-Only</span>
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-black text-[#1B4332] break-words">{item.title}</p>
                  <p className="text-xs text-slate-600">{item.subtitle}</p>
                  <p className="text-[11px] text-amber-900/90">
                    Archived {item.archivedDate || 'recently'}
                    {item.archivedBy ? ` by ${item.archivedBy}` : ''}
                    {item.archiveReason ? ` — "${item.archiveReason}"` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRestore(item.entity, item.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 transition-colors cursor-pointer"
                  >
                    <ArchiveRestore className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>

                  {item.protectedReason ? (
                    <span
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed"
                      title={item.protectedReason}
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Protected</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-300 hover:bg-rose-100 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Permanently</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <PermanentDeleteModal
        isOpen={Boolean(deleteTarget)}
        entityLabel={deleteTarget?.entityLabel || 'Record'}
        recordTitle={deleteTarget?.title || ''}
        recordSubtitle={deleteTarget?.subtitle}
        archivedDate={deleteTarget?.archivedDate}
        archivedBy={deleteTarget?.archivedBy}
        archiveReason={deleteTarget?.archiveReason}
        cascadeWarning={deleteTarget?.cascadeWarning}
        onClose={() => setDeleteTarget(null)}
        onConfirm={(reason) => {
          if (deleteTarget) {
            onPermanentDelete(deleteTarget.entity, deleteTarget.id, reason);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
