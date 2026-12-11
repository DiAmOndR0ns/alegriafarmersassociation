import React, { useState } from 'react';
import { Announcement, AssociationActivity, AssociationAchievement, OfficerRole } from '../types';
import { compressImageFile, hasAttachedImage } from '../utils/imageUpload';
import ArchiveRecordModal from './ArchiveRecordModal';
import PermanentDeleteModal from './PermanentDeleteModal';
import { 
  Megaphone, Plus, Trash2, Calendar, Shield, Tag, AlertTriangle, 
  CloudSun, DollarSign, Printer, CheckCircle, Clock, MapPin, 
  Edit3, FileText, Check, X, Trophy, Archive, ArchiveRestore,
  Camera, Users, Eye, EyeOff
} from 'lucide-react';

interface PioViewProps {
  currentRole?: OfficerRole;
  announcements: Announcement[];
  activities: AssociationActivity[];
  achievements: AssociationAchievement[];
  onAddAnnouncement: (ann: Omit<Announcement, 'id' | 'datePosted'> & { datePosted?: string }) => void;
  onToggleArchiveAnnouncement?: (id: string, archive: boolean, reason?: string) => void;
  onAddAchievement: (achievement: Omit<AssociationAchievement, 'id'>) => void;
  onToggleArchiveAchievement?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteAchievement?: (id: string, reason?: string) => void;
  onAddActivity: (activity: Omit<AssociationActivity, 'id'>) => void;
  onUpdateActivity: (activity: AssociationActivity) => void;
  onToggleArchiveActivity?: (id: string, archive: boolean, reason?: string) => void;
  onOpenReportModal?: () => void;
  /** Name credited as the author of new announcements (defaults to the PIO). */
  postedByName?: string;
  activityOrganizerName?: string;
  postingOnly?: boolean;
}

function getTodayLocalIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function matchesPioDateFilter(recordDate: string | undefined, fromDate: string, toDate: string): boolean {
  if (!fromDate && !toDate) return true;
  const iso = String(recordDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (fromDate && iso < fromDate) return false;
  if (toDate && iso > toDate) return false;
  return true;
}

export default function PioView({
  currentRole,
  announcements,
  activities = [],
  achievements = [],
  onAddAnnouncement,
  onToggleArchiveAnnouncement,
  onAddAchievement,
  onToggleArchiveAchievement,
  onDeleteAchievement,
  onAddActivity,
  onUpdateActivity,
  onToggleArchiveActivity,
  onOpenReportModal,
  postedByName = 'PIO',
  activityOrganizerName = 'PIO',
  postingOnly = false
}: PioViewProps) {
  const [activeTab, setActiveTab] = useState<'bulletins' | 'activities' | 'achievements'>('bulletins');
  const [bulletinFilter, setBulletinFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [bulletinDateFrom, setBulletinDateFrom] = useState('');
  const [bulletinDateTo, setBulletinDateTo] = useState('');
  const [activityFilter, setActivityFilter] = useState<'active' | 'archived'>('active');
  const [activityDateFrom, setActivityDateFrom] = useState('');
  const [activityDateTo, setActivityDateTo] = useState('');
  const [achievementFilter, setAchievementFilter] = useState<'active' | 'archived'>('active');
  const [archiveTarget, setArchiveTarget] = useState<{
    type: 'announcement' | 'activity' | 'achievement';
    id: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [permDeleteTarget, setPermDeleteTarget] = useState<{
    type: 'achievement';
    id: string;
    title: string;
    archivedDate?: string;
    archivedBy?: string;
    archiveReason?: string;
  } | null>(null);

  const isPresident = currentRole === 'President';

  const activeAnnouncements = announcements.filter(ann => !ann.isArchived);
  const archivedAnnouncements = announcements.filter(ann => Boolean(ann.isArchived));
  const statusScopedAnnouncements =
    bulletinFilter === 'active'
      ? activeAnnouncements
      : bulletinFilter === 'archived'
        ? archivedAnnouncements
        : announcements;
  const hasBulletinDateFilter = Boolean(bulletinDateFrom || bulletinDateTo);
  const visibleAnnouncements = statusScopedAnnouncements.filter(ann =>
    matchesPioDateFilter(ann.datePosted, bulletinDateFrom, bulletinDateTo)
  );

  const activeActivities = activities.filter(a => !a.isArchived);
  const archivedActivities = activities.filter(a => Boolean(a.isArchived));
  const statusScopedActivities = activityFilter === 'active' ? activeActivities : archivedActivities;
  const hasActivityDateFilter = Boolean(activityDateFrom || activityDateTo);
  const visibleActivities = statusScopedActivities.filter(act =>
    matchesPioDateFilter(act.scheduledDate || act.dateScheduled, activityDateFrom, activityDateTo)
  );

  const activeAchievements = achievements.filter(a => !a.isArchived);
  const archivedAchievements = achievements.filter(a => Boolean(a.isArchived));
  const visibleAchievements = achievementFilter === 'active' ? activeAchievements : archivedAchievements;

  // Announcement State
  const [showAddModal, setShowAddModal] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<string>('General');
  const [customCategory, setCustomCategory] = useState('');
  const [priority, setPriority] = useState<'Low' | 'Medium' | 'High'>('Low');
  const [datePosted, setDatePosted] = useState(getTodayLocalIso);

  const [achievementYear, setAchievementYear] = useState(String(new Date().getFullYear()));
  const [achievementTitle, setAchievementTitle] = useState('');
  const [achievementDescription, setAchievementDescription] = useState('');
  const [achievementIcon, setAchievementIcon] = useState<AssociationAchievement['icon']>('Trophy');

  const handleAddAchievement = (event: React.FormEvent) => {
    event.preventDefault();
    if (!achievementYear.trim() || !achievementTitle.trim() || !achievementDescription.trim()) return;

    onAddAchievement({
      year: achievementYear.trim(),
      title: achievementTitle.trim(),
      description: achievementDescription.trim(),
      icon: achievementIcon
    });
    setAchievementTitle('');
    setAchievementDescription('');
    setAchievementYear(String(new Date().getFullYear()));
    setAchievementIcon('Trophy');
  };

  // Activity State
  const [showAddActivityModal, setShowAddActivityModal] = useState(false);
  const [editingActivity, setEditingActivity] = useState<AssociationActivity | null>(null);

  const [actTitle, setActTitle] = useState('');
  const [actCategory, setActCategory] = useState<AssociationActivity['category']>('Training / Workshop');
  const [actCustomCategory, setActCustomCategory] = useState('');
  const [actDate, setActDate] = useState(getTodayLocalIso);
  const [actTime, setActTime] = useState('09:00 AM');
  const [actLocation, setActLocation] = useState('Barangay Alegria Covered Court');
  const [actDesc, setActDesc] = useState('');
  const [actAudience, setActAudience] = useState('All AFA Farmer Members');
  const [actStatus, setActStatus] = useState<AssociationActivity['status']>('Scheduled');
  const [actStatusReason, setActStatusReason] = useState('');
  const [actStatusReasonError, setActStatusReasonError] = useState('');
  const [actNotes, setActNotes] = useState('');
  const [actAttendeesCount, setActAttendeesCount] = useState('');
  const [actImageUrl, setActImageUrl] = useState('');
  const [actImageError, setActImageError] = useState('');
  const [isUploadingActImage, setIsUploadingActImage] = useState(false);

  const CATEGORIES = [
    { value: 'General', label: 'General Announcement' },
    { value: 'Meeting', label: 'Meeting Notice' },
    { value: 'Assistance', label: 'Farmer Assistance' },
    { value: 'Weather', label: 'Weather Warning' }
  ];

  const STANDARD_ACTIVITY_CATEGORIES = [
    'Training / Workshop',
    'Community Outreach',
    'Harvest Fair',
    'Assembly & Fiesta',
    'Livelihood Project'
  ];

  const handlePostSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCategory = category === 'Other' ? customCategory.trim() : category.trim();
    if (!title.trim() || !content.trim() || !resolvedCategory) return;

    onAddAnnouncement({
      title,
      category: resolvedCategory as any,
      content,
      priority,
      postedBy: postedByName,
      datePosted: datePosted || getTodayLocalIso()
    });

    setTitle('');
    setContent('');
    setCategory('General');
    setCustomCategory('');
    setPriority('Low');
    setDatePosted(getTodayLocalIso());
    setShowAddModal(false);
  };

  const handleOpenAddActivity = () => {
    setEditingActivity(null);
    setActTitle('');
    setActCategory('Training / Workshop');
    setActCustomCategory('');
    setActDate(getTodayLocalIso());
    setActTime('09:00 AM');
    setActLocation('Barangay Alegria Covered Court');
    setActDesc('');
    setActAudience('All AFA Farmer Members');
    setActStatus('Scheduled');
    setActStatusReason('');
    setActStatusReasonError('');
    setActNotes('');
    setActAttendeesCount('');
    setActImageUrl('');
    setActImageError('');
    setShowAddActivityModal(true);
  };

  const handleOpenEditActivity = (act: AssociationActivity) => {
    setEditingActivity(act);
    setActTitle(act.title);
    if (STANDARD_ACTIVITY_CATEGORIES.includes(act.category)) {
      setActCategory(act.category);
      setActCustomCategory('');
    } else {
      setActCategory('Other');
      setActCustomCategory(act.category === 'Other' ? '' : act.category);
    }
    setActDate(act.scheduledDate);
    setActTime(act.scheduledTime);
    setActLocation(act.location);
    setActDesc(act.description);
    setActAudience(act.targetAudience || 'All AFA Farmer Members');
    setActStatus(act.status);
    setActStatusReason(act.statusReason || '');
    setActStatusReasonError('');
    setActNotes(act.documentedNotes || '');
    setActAttendeesCount(act.attendeesCount && act.attendeesCount > 0 ? String(act.attendeesCount) : '');
    setActImageUrl(act.imageUrl || '');
    setActImageError('');
    setShowAddActivityModal(true);
  };

  const handleActivityImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActImageError('');
    setIsUploadingActImage(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 1000,
        maxHeight: 750,
        quality: 0.8,
        maxDataUrlLength: 240_000
      });
      setActImageUrl(compressed);
    } catch (err: any) {
      setActImageError(err?.message || 'Unable to process the selected image.');
    } finally {
      setIsUploadingActImage(false);
    }
  };

  const handleSaveActivity = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedActCategory = actCategory === 'Other' ? actCustomCategory.trim() : actCategory;
    if (!actTitle.trim() || !actDesc.trim() || !resolvedActCategory) return;
    if (editingActivity && ['Postponed', 'Cancelled'].includes(actStatus) && !actStatusReason.trim()) {
      setActStatusReasonError('Please provide a reason before saving this status.');
      return;
    }

    const parsedAttendees = actAttendeesCount.trim()
      ? Math.max(0, Math.floor(Number(actAttendeesCount) || 0))
      : undefined;
    const cleanImageUrl = hasAttachedImage(actImageUrl) ? actImageUrl.trim() : undefined;

    if (editingActivity) {
      if (postingOnly) return;
      onUpdateActivity({
        ...editingActivity,
        title: actTitle,
        category: resolvedActCategory,
        scheduledDate: actDate,
        dateScheduled: actDate,
        scheduledTime: actTime,
        timeScheduled: actTime,
        location: actLocation,
        description: actDesc,
        targetAudience: actAudience,
        status: actStatus,
        statusReason: ['Postponed', 'Cancelled'].includes(actStatus) ? actStatusReason.trim() : undefined,
        documentedNotes: actNotes,
        attendeesCount: parsedAttendees,
        imageUrl: cleanImageUrl,
      });
    } else {
      onAddActivity({
        title: actTitle,
        category: resolvedActCategory,
        scheduledDate: actDate,
        dateScheduled: actDate,
        scheduledTime: actTime,
        timeScheduled: actTime,
        location: actLocation,
        description: actDesc,
        targetAudience: actAudience,
        status: 'Scheduled',
        documentedNotes: actNotes,
        attendeesCount: parsedAttendees,
        imageUrl: cleanImageUrl,
        organizer: activityOrganizerName
      });
    }

    setShowAddActivityModal(false);
  };

  const getCategoryIcon = (cat: string) => {
    switch (cat) {
      case 'Meeting':
        return <Calendar className="w-4 h-4 text-emerald-700 shrink-0" />;
      case 'Assistance':
        return <Tag className="w-4 h-4 text-blue-700 shrink-0" />;
      case 'Weather':
        return <CloudSun className="w-4 h-4 text-amber-700 shrink-0" />;
      case 'Price Advisory':
        return <DollarSign className="w-4 h-4 text-amber-800 shrink-0" />;
      default:
        return <Megaphone className="w-4 h-4 text-[#2D6A4F] shrink-0" />;
    }
  };

  const getPriorityClass = (pri: string) => {
    switch (pri) {
      case 'High':
        return 'bg-red-100 text-red-800 border border-red-300';
      case 'Medium':
        return 'bg-amber-100 text-amber-900 border border-amber-300';
      default:
        return 'bg-[#EAF4EC] text-[#1B4332] border border-[#B7D9BF]';
    }
  };

  return (
    <div id="pio-view-container" className="space-y-6">
      {/* PIO BANNER AND ACTION BUTTON */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#EAF4EC] p-4 rounded-2xl border border-[#B7D9BF]">
        <div>
          <h2 className="text-xl font-bold text-[#1B4332] flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-[#2D6A4F]" />
            <span>{postingOnly ? 'Authorized Announcement & Activity Posting' : 'PIO Communications & Activity Management'}</span>
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3 shrink-0 w-full sm:w-auto">
          {onOpenReportModal && (
            <button
              id="pio-report-btn"
              type="button"
              onClick={onOpenReportModal}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-white hover:bg-[#F5FAF6] text-[#1B4332] border border-[#B7D9BF] rounded-xl shadow-sm transition-all cursor-pointer w-full sm:w-auto"
            >
              <Printer className="w-4 h-4 text-[#1B4332] shrink-0" />
              <span>Export PIO Report</span>
            </button>
          )}

          {activeTab === 'bulletins' ? (
            <button
              id="post-announcement-btn"
              onClick={() => {
                setDatePosted(getTodayLocalIso());
                setShowAddModal(true);
              }}
              className="flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl shadow-sm transition-all w-full sm:w-auto shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Post Bulletin</span>
            </button>
          ) : activeTab === 'activities' ? (
            <button
              id="add-activity-btn"
              onClick={handleOpenAddActivity}
              className="flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#2D6A4F] hover:bg-[#1B4332] text-white rounded-xl shadow-sm transition-all w-full sm:w-auto shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Schedule Activity</span>
            </button>
          ) : null}
          {activeTab === 'achievements' && (
            <span className="text-xs font-semibold text-[#4A5F57]">Manage milestones shown in the guest portal</span>
          )}
        </div>
      </div>

      {/* MODULE TABS */}
      <div className="flex border-b border-[#D5CFC1] space-x-4">
        <button
          onClick={() => setActiveTab('bulletins')}
          className={`pb-3 text-sm font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
            activeTab === 'bulletins'
              ? 'border-[#1B4332] text-[#1B4332]'
              : 'border-transparent text-[#6A7F72] hover:text-[#1B4332]'
          }`}
        >
          <Megaphone className="w-4 h-4" />
          <span>Announcements ({announcements.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('activities')}
          className={`pb-3 text-sm font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
            activeTab === 'activities'
              ? 'border-[#2D6A4F] text-[#2D6A4F]'
              : 'border-transparent text-[#6A7F72] hover:text-[#1B4332]'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>Activities ({activities.length})</span>
        </button>
        {!postingOnly && <button
          onClick={() => setActiveTab('achievements')}
          className={`pb-3 text-sm font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
            activeTab === 'achievements'
              ? 'border-amber-600 text-amber-700'
              : 'border-transparent text-[#6A7F72] hover:text-[#1B4332]'
          }`}
        >
          <Trophy className="w-4 h-4" />
          <span>Achievements ({achievements.length})</span>
        </button>}
      </div>

      {!postingOnly && activeTab === 'achievements' && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-5">
          <form onSubmit={handleAddAchievement} className="bg-white border border-[#D5CFC1] rounded-2xl p-5 space-y-3 shadow-sm">
            <h3 className="text-base font-black text-[#1B4332]">Add Association Achievement</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-bold text-[#1B4332] space-y-1">
                <span>Year</span>
                <input required value={achievementYear} onChange={event => setAchievementYear(event.target.value)} className="w-full px-3 py-2 text-sm font-normal border border-[#D5CFC1] rounded-lg text-slate-900" />
              </label>
              <label className="text-xs font-bold text-[#1B4332] space-y-1">
                <span>Icon</span>
                <select value={achievementIcon} onChange={event => setAchievementIcon(event.target.value as AssociationAchievement['icon'])} className="w-full px-3 py-2 text-sm border border-[#D5CFC1] rounded-lg text-slate-900">
                  <option value="Trophy">Trophy</option>
                  <option value="Award">Award</option>
                  <option value="ShieldCheck">Shield</option>
                  <option value="BookOpen">Book</option>
                  <option value="Milestone">Milestone</option>
                </select>
              </label>
            </div>
            <label className="block text-xs font-bold text-[#1B4332] space-y-1">
              <span>Achievement title</span>
              <input required value={achievementTitle} onChange={event => setAchievementTitle(event.target.value)} className="w-full px-3 py-2 text-sm font-normal border border-[#D5CFC1] rounded-lg text-slate-900" />
            </label>
            <label className="block text-xs font-bold text-[#1B4332] space-y-1">
              <span>Description</span>
              <textarea required rows={4} value={achievementDescription} onChange={event => setAchievementDescription(event.target.value)} className="w-full px-3 py-2 text-sm font-normal border border-[#D5CFC1] rounded-lg text-slate-900" />
            </label>
            <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 bg-[#1B4332] hover:bg-[#143326] text-white rounded-lg text-sm font-bold">
              <Plus className="w-4 h-4" /> Add Achievement
            </button>
          </form>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-[#F5FAF6] border border-[#D5CFC1] rounded-xl px-3 py-2">
              <button
                type="button"
                onClick={() => setAchievementFilter('active')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${achievementFilter === 'active' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
              >
                Active ({activeAchievements.length})
              </button>
              <button
                type="button"
                onClick={() => setAchievementFilter('archived')}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${achievementFilter === 'archived' ? 'bg-amber-700 text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Archived ({archivedAchievements.length})</span>
              </button>
            </div>
            {visibleAchievements.length ? visibleAchievements.map(achievement => (
              <article key={achievement.id} className={`border rounded-2xl p-4 flex justify-between gap-4 ${achievement.isArchived ? 'bg-[#FAF8F5] border-amber-300/80' : 'bg-white border-[#D5CFC1]'}`}>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-bold text-amber-700">{achievement.year}</p>
                    {achievement.isArchived && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase bg-amber-100 text-amber-900 border border-amber-300">
                        Archived
                      </span>
                    )}
                  </div>
                  <h4 className="font-black text-[#1B4332]">{achievement.title}</h4>
                  <p className="text-sm text-slate-700 mt-1 whitespace-pre-line">{achievement.description}</p>
                  {achievement.isArchived && achievement.archivedDate && (
                    <p className="text-[11px] text-amber-800 mt-1.5">
                      Archived {achievement.archivedDate}{achievement.archivedBy ? ` by ${achievement.archivedBy}` : ''}{achievement.archiveReason ? ` — "${achievement.archiveReason}"` : ''}
                    </p>
                  )}
                </div>
                <div className="flex items-start gap-1.5 shrink-0">
                  {achievement.isArchived ? (
                    <>
                      {onToggleArchiveAchievement && (
                        <button
                          type="button"
                          onClick={() => onToggleArchiveAchievement(achievement.id, false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 cursor-pointer"
                        >
                          <ArchiveRestore className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                      )}
                      {isPresident && onDeleteAchievement && (
                        <button
                          type="button"
                          aria-label={`Permanently delete ${achievement.title}`}
                          onClick={() => setPermDeleteTarget({
                            type: 'achievement',
                            id: achievement.id,
                            title: achievement.title,
                            archivedDate: achievement.archivedDate,
                            archivedBy: achievement.archivedBy,
                            archiveReason: achievement.archiveReason,
                          })}
                          className="p-2 text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg cursor-pointer"
                          title="Delete Permanently (President Only)"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </>
                  ) : (
                    onToggleArchiveAchievement && (
                      <button
                        type="button"
                        aria-label={`Archive ${achievement.title}`}
                        onClick={() => setArchiveTarget({
                          type: 'achievement',
                          id: achievement.id,
                          title: achievement.title,
                          subtitle: `Year: ${achievement.year}`,
                        })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Archive</span>
                      </button>
                    )
                  )}
                </div>
              </article>
            )) : (
              <div className="bg-white border border-dashed border-[#B8CDBE] rounded-2xl p-8 text-center text-sm text-[#6A7F72]">
                {achievementFilter === 'archived'
                  ? 'No archived achievements yet.'
                  : 'No achievements added yet. New entries will appear in the public guest portal.'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 1: ANNOUNCEMENTS */}
      {activeTab === 'bulletins' && (
        <div className="space-y-4">
          {/* Active / Hidden Notices / All + Date Filter Bar */}
          <div className="space-y-2.5 bg-[#F5FAF6] border border-[#D5CFC1] rounded-xl px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBulletinFilter('active')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    bulletinFilter === 'active'
                      ? 'bg-[#1B4332] text-white shadow-xs'
                      : 'bg-white text-[#1B4332] border border-[#D5CFC1] hover:bg-[#EAF4EC]'
                  }`}
                >
                  Active ({activeAnnouncements.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBulletinFilter('archived')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    bulletinFilter === 'archived'
                      ? 'bg-amber-700 text-white shadow-xs'
                      : 'bg-white text-[#1B4332] border border-[#D5CFC1] hover:bg-amber-50'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Hidden Notices ({archivedAnnouncements.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBulletinFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    bulletinFilter === 'all'
                      ? 'bg-[#2D6A4F] text-white shadow-xs'
                      : 'bg-white text-[#1B4332] border border-[#D5CFC1] hover:bg-[#EAF4EC]'
                  }`}
                >
                  All ({announcements.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <Calendar className="w-3.5 h-3.5 text-[#2D6A4F] shrink-0" />
                <label htmlFor="pio-bulletin-date-from" className="text-[11px] font-bold text-[#1B4332]">From</label>
                <input
                  id="pio-bulletin-date-from"
                  type="date"
                  value={bulletinDateFrom}
                  onChange={(e) => setBulletinDateFrom(e.target.value)}
                  className="px-2 py-1 text-xs bg-white border border-[#D5CFC1] rounded-lg text-slate-900 focus:outline-none focus:border-[#1B4332]"
                />
                <label htmlFor="pio-bulletin-date-to" className="text-[11px] font-bold text-[#1B4332]">To</label>
                <input
                  id="pio-bulletin-date-to"
                  type="date"
                  value={bulletinDateTo}
                  onChange={(e) => setBulletinDateTo(e.target.value)}
                  className="px-2 py-1 text-xs bg-white border border-[#D5CFC1] rounded-lg text-slate-900 focus:outline-none focus:border-[#1B4332]"
                />
                {hasBulletinDateFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setBulletinDateFrom('');
                      setBulletinDateTo('');
                    }}
                    className="px-2 py-1 text-[11px] font-bold rounded-lg bg-white border border-[#D5CFC1] text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <span className="block text-[11px] text-[#4A5F57]">
              Hidden notices are removed from the public Guest Portal and Member Board, and remain permanently retained here for audit history.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleAnnouncements.length > 0 ? (
              visibleAnnouncements.map((ann) => (
                <div 
                  key={ann.id} 
                  className={`border rounded-2xl p-5 hover:border-[#1B4332] transition-all shadow-md flex flex-col justify-between ${
                    ann.isArchived
                      ? 'bg-[#FAF8F5] border-amber-300/80 opacity-90'
                      : ann.priority === 'High'
                        ? 'bg-white border-red-500/15'
                        : 'bg-white border-[#D5CFC1]'
                  }`}
                >
                  <div>
                    <div className="flex justify-between items-start gap-2 border-b border-[#E9E4D9] pb-2.5 mb-3.5">
                      <div className="flex items-center gap-2 min-w-0">
                        {getCategoryIcon(ann.category)}
                        <span className="text-xs text-[#6A7F72] font-medium truncate">
                          {ann.category}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {ann.isArchived && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase bg-amber-100 text-amber-900 border border-amber-300">
                            Hidden
                          </span>
                        )}
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${getPriorityClass(ann.priority)}`}>
                          {ann.priority} Priority
                        </span>
                      </div>
                    </div>

                    <h3 className="text-base font-bold text-[#1B4332] leading-snug">{ann.title}</h3>
                    <p className="text-xs text-[#6A7F72] mt-1">
                      Posted: {ann.datePosted}
                      {ann.isArchived && ann.archivedDate ? ` • Hidden: ${ann.archivedDate}` : ''}
                    </p>

                    <p className="text-sm text-[#4B6259] mt-3 whitespace-pre-line leading-relaxed">
                      {ann.content}
                    </p>
                  </div>

                  <div className="mt-5 pt-3.5 border-t border-[#E9E4D9] flex justify-between items-center gap-2 text-xs">
                    <span className="text-[#6A7F72] truncate">By: {ann.postedBy}</span>
                    {!postingOnly && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onToggleArchiveAnnouncement && (
                          <button
                            id={`archive-ann-${ann.id}`}
                            type="button"
                            onClick={() => {
                              if (ann.isArchived) {
                                onToggleArchiveAnnouncement(ann.id, false);
                              } else {
                                setArchiveTarget({
                                  type: 'announcement',
                                  id: ann.id,
                                  title: ann.title,
                                  subtitle: `${ann.category} • Posted ${ann.datePosted}`,
                                });
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                              ann.isArchived
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                            }`}
                            title={ann.isArchived ? 'Show Announcement on Guest Portal & Member Board' : 'Hide Announcement from Portal & Member Board'}
                          >
                            {ann.isArchived ? (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>Show on Portal</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Hide</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="col-span-full bg-white border border-[#D5CFC1] rounded-2xl p-8 text-center text-[#6A7F72] space-y-2">
                <p>
                  {hasBulletinDateFilter
                    ? 'No announcements match the selected date range.'
                    : bulletinFilter === 'archived'
                      ? 'No hidden announcements yet.'
                      : 'No active announcements posted on the board yet.'}
                </p>
                {hasBulletinDateFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setBulletinDateFrom('');
                      setBulletinDateTo('');
                    }}
                    className="px-3 py-1.5 text-xs font-bold rounded-lg bg-[#EAF4EC] text-[#1B4332] border border-[#B7D9BF] hover:bg-[#D8F3DC] cursor-pointer"
                  >
                    Clear date filter
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ASSOCIATION ACTIVITIES & EVENTS */}
      {activeTab === 'activities' && (
        <div className="space-y-4">
          <div className="space-y-2.5 bg-[#F5FAF6] border border-[#D5CFC1] rounded-xl px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActivityFilter('active')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${activityFilter === 'active' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
                >
                  Active ({activeActivities.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivityFilter('archived')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${activityFilter === 'archived' ? 'bg-amber-700 text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archived Activities ({archivedActivities.length})</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <Calendar className="w-3.5 h-3.5 text-[#2D6A4F] shrink-0" />
                <label htmlFor="pio-activity-date-from" className="text-[11px] font-bold text-[#1B4332]">From</label>
                <input
                  id="pio-activity-date-from"
                  type="date"
                  value={activityDateFrom}
                  onChange={(e) => setActivityDateFrom(e.target.value)}
                  className="px-2 py-1 text-xs bg-white border border-[#D5CFC1] rounded-lg text-slate-900 focus:outline-none focus:border-[#1B4332]"
                />
                <label htmlFor="pio-activity-date-to" className="text-[11px] font-bold text-[#1B4332]">To</label>
                <input
                  id="pio-activity-date-to"
                  type="date"
                  value={activityDateTo}
                  onChange={(e) => setActivityDateTo(e.target.value)}
                  className="px-2 py-1 text-xs bg-white border border-[#D5CFC1] rounded-lg text-slate-900 focus:outline-none focus:border-[#1B4332]"
                />
                {hasActivityDateFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setActivityDateFrom('');
                      setActivityDateTo('');
                    }}
                    className="px-2 py-1 text-[11px] font-bold rounded-lg bg-white border border-[#D5CFC1] text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <span className="block text-[11px] text-[#4A5F57]">
              Archived activities are hidden from active schedules and public feeds, and remain permanently retained in this PIO Archive for audit and event-expense reference.
            </span>
          </div>
          {visibleActivities.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleActivities.map((act) => (
                <div
                  key={act.id}
                  className={`border rounded-2xl p-5 shadow-md flex flex-col justify-between space-y-4 hover:border-[#1B4332] transition-all ${act.isArchived ? 'bg-[#FAF8F5] border-amber-300/80' : 'bg-white border-[#D5CFC1]'}`}
                >
                  <div className="space-y-3">
                    <div className="flex justify-between items-start gap-2 border-b border-[#E9E4D9] pb-3">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-300">
                            {act.category}
                          </span>
                          {act.isArchived && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                              Archived
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-[#1B4332] mt-1.5">{act.title}</h3>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          act.status === 'Completed' ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' :
                          act.status === 'In Progress' ? 'bg-amber-100 text-amber-800 border border-amber-300' :
                          act.status === 'Cancelled' ? 'bg-rose-100 text-rose-800 border border-rose-300' :
                          act.status === 'Postponed' ? 'bg-orange-100 text-orange-800 border border-orange-300' :
                          'bg-blue-100 text-blue-800 border border-blue-300'
                        }`}>
                          {act.status}
                        </span>

                        {!postingOnly && !act.isArchived && <button
                          type="button"
                          onClick={() => handleOpenEditActivity(act)}
                          className="p-1.5 rounded-lg bg-[#F5FAF6] border border-[#D5CFC1] text-[#4B6259] hover:text-[#1B4332] transition-all cursor-pointer"
                          title="Edit Activity & Record Documentation"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>}

                        {!postingOnly && act.isArchived ? (
                          <>
                            {onToggleArchiveActivity && (
                              <button
                                type="button"
                                onClick={() => onToggleArchiveActivity(act.id, false)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                                title="Restore Activity"
                              >
                                <ArchiveRestore className="w-3.5 h-3.5" />
                                <span>Restore</span>
                              </button>
                            )}
                          </>
                        ) : (
                          !postingOnly && onToggleArchiveActivity && (
                            <button
                              type="button"
                              onClick={() => setArchiveTarget({
                                type: 'activity',
                                id: act.id,
                                title: act.title,
                                subtitle: `${act.scheduledDate} • ${act.location}`,
                              })}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 transition-all cursor-pointer"
                              title="Archive Activity"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>Archive</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-[#4B6259] bg-[#F5FAF6] p-3 rounded-xl border border-[#E9E4D9]">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#0D47A1] shrink-0" />
                        <span>{act.scheduledDate}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[#B26A00] shrink-0" />
                        <span>{act.scheduledTime}</span>
                      </div>
                      <div className="col-span-2 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#2D6A4F] shrink-0" />
                        <span className="truncate">{act.location}</span>
                      </div>
                    </div>

                    <p className="text-sm text-slate-700 leading-relaxed break-words">{act.description}</p>

                    {hasAttachedImage(act.imageUrl) && (
                      <div className="relative overflow-hidden rounded-xl border border-[#D5CFC1] bg-[#FAF8F5]">
                        <img
                          src={act.imageUrl}
                          alt={`${act.title} documentation photo`}
                          className="w-full h-44 object-cover"
                        />
                        {act.status === 'Completed' && (
                          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-[#1B4332]/90 px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
                            <Camera className="w-3 h-3" />
                            <span>Event Documentation</span>
                          </span>
                        )}
                      </div>
                    )}

                    {act.statusReason && (
                      <p className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs leading-relaxed text-orange-900">
                        <strong>{act.status === 'Cancelled' ? 'Cancellation reason:' : 'Postponement reason:'}</strong>{' '}
                        {act.statusReason}
                      </p>
                    )}

                    {act.documentedNotes && (
                      <div className="bg-[#FAF8F5] border-2 border-[#E9E4D9] p-3 rounded-xl space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#4A5F57] flex items-center gap-1">
                          <FileText className="w-3 h-3" />
                          <span>Documentation Notes</span>
                        </span>
                        <p className="text-xs text-slate-800 leading-relaxed break-words">{act.documentedNotes}</p>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[#E9E4D9] flex flex-wrap justify-between items-center gap-2 text-[11px] text-[#5D6B54] font-semibold">
                    <span>Organizer: {act.organizer}</span>
                    <div className="flex items-center gap-3">
                      {typeof act.attendeesCount === 'number' && act.attendeesCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[#1B4332] font-bold">
                          <Users className="w-3 h-3" />
                          <span>{act.attendeesCount} attendees</span>
                        </span>
                      )}
                      <span>Audience: {act.targetAudience || 'AFA Members'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-white border border-[#D5CFC1] rounded-2xl p-8 text-center text-[#6A7F72] space-y-2">
              <p>
                {hasActivityDateFilter
                  ? 'No activities match the selected date range.'
                  : activityFilter === 'archived'
                    ? 'No archived activities yet.'
                    : 'No association activities or events scheduled yet.'}
              </p>
              {hasActivityDateFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setActivityDateFrom('');
                    setActivityDateTo('');
                  }}
                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-[#EAF4EC] text-[#1B4332] border border-[#B7D9BF] hover:bg-[#D8F3DC] cursor-pointer"
                >
                  Clear date filter
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* CREATE ANNOUNCEMENT MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl">
            <div className="bg-[#EAF4EC] px-5 py-4 border-b border-[#D5CFC1] flex justify-between items-center">
              <h3 className="font-bold text-[#1B4332] text-base">Post to Public Announcement Board</h3>
              <button
                onClick={() => setShowAddModal(false)}
                aria-label="Close announcement form"
                className="text-black hover:text-rose-700 hover:bg-rose-100 rounded-lg w-8 h-8 flex items-center justify-center text-lg font-bold border border-[#D5CFC1] bg-white transition-colors cursor-pointer"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handlePostSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Bulletin Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="announcement-date-input" className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Announcement Date</label>
                  <input
                    id="announcement-date-input"
                    type="date"
                    required
                    value={datePosted}
                    onChange={(e) => setDatePosted(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 focus:outline-none focus:border-[#2D6A4F]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Category Type</label>
                  <select
                    value={category}
                    onChange={(e) => {
                      if (e.target.value === 'Other') setCustomCategory('');
                      setCategory(e.target.value as any);
                    }}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 focus:outline-none focus:border-[#2D6A4F]"
                  >
                    {CATEGORIES.map(cat => (
                      <option key={cat.value} value={cat.value}>{cat.label}</option>
                    ))}
                    <option value="Other">Other (Type your own)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Priority Badge</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as any)}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 focus:outline-none focus:border-[#2D6A4F]"
                  >
                    <option value="Low">Low Priority</option>
                    <option value="Medium">Medium Priority</option>
                    <option value="High">High Priority</option>
                  </select>
                </div>
              </div>

              {category === 'Other' && (
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">New Category Name</label>
                  <input
                    type="text"
                    required
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Announcement Content</label>
                <textarea
                  rows={5}
                  required
                  placeholder="Write clear, comprehensive details for the Barangay Alegria farming community..."
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] font-sans"
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 py-2.5 text-sm font-semibold bg-white border border-[#B8CDBE] hover:bg-[#F5F8F4] text-[#1B4332] rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 text-sm font-black bg-[#2D6A4F] hover:bg-[#1B4332] text-white rounded-xl shadow-sm transition-all cursor-pointer"
                >
                  Publish Broadcast
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SCHEDULE / EDIT ACTIVITY MODAL */}
      {showAddActivityModal && (
        <div className="fixed inset-0 bg-[#0B1F17]/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 z-50 animate-fade-in text-left">
          <div className="bg-white w-full max-w-4xl max-h-[94vh] flex flex-col rounded-3xl shadow-2xl overflow-hidden">

            {/* HEADER */}
            <div className="bg-[#1B4332] text-white px-5 sm:px-6 py-4 shrink-0 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2.5 rounded-xl bg-white/15 shrink-0">
                  <Calendar className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-base leading-tight truncate">
                    {editingActivity ? 'Edit Activity' : 'Schedule Activity'}
                  </h3>
                </div>
              </div>
              <button
                onClick={() => setShowAddActivityModal(false)}
                aria-label="Close activity form"
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* BODY */}
            <form onSubmit={handleSaveActivity} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-3 space-y-2.5">

                {/* TITLE */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">Title</label>
                  <input
                    type="text"
                    required
                    value={actTitle}
                    onChange={(e) => setActTitle(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">Category</label>
                    <select
                      value={actCategory}
                      onChange={(e) => {
                        const nextCat = e.target.value as any;
                        setActCategory(nextCat);
                        if (nextCat !== 'Other') setActCustomCategory('');
                      }}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors cursor-pointer"
                    >
                      <option value="Training / Workshop">Training / Workshop</option>
                      <option value="Community Outreach">Community Outreach</option>
                      <option value="Harvest Fair">Harvest Fair</option>
                      <option value="Assembly & Fiesta">Assembly &amp; Fiesta</option>
                      <option value="Livelihood Project">Livelihood Project</option>
                      <option value="Other">Other (Type your own)</option>
                    </select>
                    {actCategory === 'Other' && (
                      <div className="pt-1.5">
                        <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider mb-1">
                          Specify Activity Category
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={80}
                          value={actCustomCategory}
                          onChange={(e) => setActCustomCategory(e.target.value)}
                          placeholder="e.g., Tree Planting, Seed Distribution, Medical Mission..."
                          className="w-full px-3.5 py-2 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors"
                        />
                      </div>
                    )}
                  </div>

                  {editingActivity ? (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">Status</label>
                      <select
                        value={actStatus}
                        onChange={(e) => {
                          setActStatus(e.target.value as AssociationActivity['status']);
                          setActStatusReasonError('');
                        }}
                        className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors cursor-pointer"
                      >
                        <option value="Scheduled">Scheduled</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Completed">Completed</option>
                        <option value="Postponed">Postponed</option>
                        <option value="Cancelled">Cancelled</option>
                      </select>
                      <p className="text-xs leading-relaxed text-[#4A5F57]">
                        {actStatus === 'Completed'
                          ? 'Marking an activity Completed closes it to new linked expense entries.'
                          : 'Treasurers can link expenses while this activity is Scheduled or In Progress.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">Status</label>
                      <p className="px-3.5 py-2.5 text-sm text-slate-700 bg-emerald-50 border-2 border-emerald-200 rounded-xl">
                        Scheduled — You can update the status after the event.
                      </p>
                    </div>
                  )}
                </div>

                {editingActivity && ['Postponed', 'Cancelled'].includes(actStatus) && (
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">
                      {actStatus === 'Cancelled' ? 'Cancellation reason' : 'Postponement reason'}
                      <span className="ml-1 text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={actStatusReason}
                      onChange={(e) => {
                        setActStatusReason(e.target.value);
                        setActStatusReasonError('');
                      }}
                      placeholder="Explain why this event was postponed or cancelled..."
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors resize-y"
                    />
                    {actStatusReasonError && <p role="alert" className="text-xs font-semibold text-rose-700">{actStatusReasonError}</p>}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">Date</label>
                    <input
                      type="date"
                      required
                      value={actDate}
                      onChange={(e) => setActDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">Time</label>
                    <input
                      type="text"
                      required
                      value={actTime}
                      onChange={(e) => setActTime(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">Venue</label>
                    <input
                      type="text"
                      required
                      value={actLocation}
                      onChange={(e) => setActLocation(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">Description</label>
                  <textarea
                    rows={2}
                    required
                    placeholder="Purpose of this activity..."
                    value={actDesc}
                    onChange={(e) => setActDesc(e.target.value)}
                    className="w-full h-[64px] px-3.5 py-2 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">
                    Documentation Notes <span className="font-semibold normal-case text-slate-400">(optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Post-event accomplishments, highlights, or agreements..."
                    value={actNotes}
                    onChange={(e) => setActNotes(e.target.value)}
                    className="w-full h-[64px] px-3.5 py-2 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  {editingActivity && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">
                        Attendees Count <span className="font-semibold normal-case text-slate-400">(optional)</span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step={1}
                        placeholder="e.g., 42"
                        value={actAttendeesCount}
                        onChange={(e) => setActAttendeesCount(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm bg-[#FAF8F5] border-2 border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:bg-white transition-colors"
                      />
                    </div>
                  )}

                  <div className={`space-y-1.5 ${editingActivity ? '' : 'sm:col-span-2'}`}>
                    <label className="block text-[11px] font-black text-[#4A5F57] uppercase tracking-wider">
                      {actStatus === 'Completed' ? 'Concluded Activity Documentation Photo' : 'Activity Photo'}{' '}
                      <span className="font-semibold normal-case text-slate-400">(optional)</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-[#EAF4EC] text-[#1B4332] border border-[#B7D9BF] hover:bg-[#D8F3DC] transition-colors cursor-pointer">
                        <Camera className="w-3.5 h-3.5" />
                        <span>{isUploadingActImage ? 'Compressing...' : actImageUrl ? 'Replace Photo' : 'Attach Event Photo'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={handleActivityImageUpload}
                          disabled={isUploadingActImage}
                          className="hidden"
                        />
                      </label>
                      {hasAttachedImage(actImageUrl) && (
                        <button
                          type="button"
                          onClick={() => {
                            setActImageUrl('');
                            setActImageError('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-bold rounded-xl bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                    {actImageError && (
                      <p role="alert" className="text-xs font-semibold text-rose-700">{actImageError}</p>
                    )}
                    {hasAttachedImage(actImageUrl) && (
                      <div className="mt-2 overflow-hidden rounded-xl border border-[#D5CFC1] bg-[#FAF8F5]">
                        <img
                          src={actImageUrl}
                          alt="Activity documentation preview"
                          className="w-full max-h-44 object-cover"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* FOOTER */}
              <div className="px-5 sm:px-6 py-3 bg-[#FAF8F5] border-t border-[#E9E4D9] flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddActivityModal(false)}
                  className="px-4 py-2.5 text-sm font-bold bg-white border-2 border-[#D5CFC1] text-[#1B4332] hover:bg-[#F0EDE7] rounded-xl cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-sm font-black bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl shadow-sm cursor-pointer transition-colors flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingActivity ? 'Save Changes' : 'Save Activity'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ArchiveRecordModal
        isOpen={Boolean(archiveTarget)}
        mode={archiveTarget?.type === 'announcement' ? 'hide' : 'archive'}
        entityLabel={
          archiveTarget?.type === 'announcement'
            ? 'Announcement'
            : archiveTarget?.type === 'activity'
              ? 'Activity'
              : 'Achievement'
        }
        recordTitle={archiveTarget?.title || ''}
        recordSubtitle={archiveTarget?.subtitle}
        impactNote={
          archiveTarget?.type === 'announcement'
            ? 'Hiding removes this announcement from the public Guest Portal and Member Board. It remains permanently retained under Hidden Notices for audit history and can be shown again anytime.'
            : archiveTarget?.type === 'activity'
              ? 'Archiving hides this activity and its auto-posted board announcement from public and member views. Both remain permanently retained in the PIO Archive for audit history and can be restored anytime.'
              : 'Archiving hides this achievement from the public Guest Portal and Member Board. You can restore it anytime.'
        }
        onClose={() => setArchiveTarget(null)}
        onConfirm={(reason) => {
          if (!archiveTarget) return;
          if (archiveTarget.type === 'announcement') onToggleArchiveAnnouncement?.(archiveTarget.id, true, reason);
          else if (archiveTarget.type === 'activity') onToggleArchiveActivity?.(archiveTarget.id, true, reason);
          else onToggleArchiveAchievement?.(archiveTarget.id, true, reason);
          setArchiveTarget(null);
        }}
      />

      <PermanentDeleteModal
        isOpen={Boolean(permDeleteTarget)}
        entityLabel="Achievement"
        recordTitle={permDeleteTarget?.title || ''}
        archivedDate={permDeleteTarget?.archivedDate}
        archivedBy={permDeleteTarget?.archivedBy}
        archiveReason={permDeleteTarget?.archiveReason}
        onClose={() => setPermDeleteTarget(null)}
        onConfirm={(reason) => {
          if (!permDeleteTarget) return;
          onDeleteAchievement?.(permDeleteTarget.id, reason);
          setPermDeleteTarget(null);
        }}
      />
    </div>
  );
}
