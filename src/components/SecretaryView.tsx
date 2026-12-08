import React, { useState } from 'react';
import { Member, PendingMember, Meeting, Resolution, User, MemberAffiliation, OfficerRole, PasswordResetResult, MembershipPayment } from '../types';
import {
  Users, BookOpen, FileText, Plus, Search,
  MapPin, CheckCircle, FilePlus, Calendar,
  Trash2, UserPlus, Info, Tag, Printer, UserCheck,
  CheckCircle2, AlertCircle, XCircle, Award, Sparkles, ShieldCheck, Clock,
  Key, KeyRound, Copy, Check, Eye, EyeOff, RefreshCw, Edit3, Archive, ArchiveRestore
} from 'lucide-react';
import PrintMinutesModal from './PrintMinutesModal';
import PrintAttendanceModal from './PrintAttendanceModal';
import RollCallModal from './RollCallModal';
import SecretaryTemplatesModal from './SecretaryTemplatesModal';
import AFAMemberLists from './AFAMemberLists';
import MemberIdBadgeModal from './MemberIdBadgeModal';
import AffiliationManager from './AffiliationManager';
import ArchiveRecordModal from './ArchiveRecordModal';
import PermanentDeleteModal from './PermanentDeleteModal';
import { splitName } from '../utils/names';
import { getMembershipStanding, hasAssignedMemberId, PENDING_MEMBER_ID_LABEL, UNPAID_DUES_REASON } from '../utils/membership';
import { generateInitialPassword, validatePasswordPolicy } from '../utils/passwordPolicy';

interface SecretaryViewProps {
  members: Member[];
  pendingMembers?: PendingMember[];
  users?: User[];
  currentUser?: User;
  currentRole?: OfficerRole;
  onAddMember: (
    member: Omit<Member, 'id' | 'joinedDate'>,
    loginCredentials?: { username: string; initialPassword?: string }
  ) => { saved: boolean; accountCreated: boolean } | Promise<{ saved: boolean; accountCreated: boolean }> | void;
  onUpdateMember?: (member: Member) => void;
  onUpdateMemberStatus: (id: string, status: 'Active' | 'Inactive') => void;
  onToggleArchiveMember?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteMember?: (id: string, reason?: string) => void;
  onDeletePendingMember?: (id: string) => void;
  onApproveMemberRegistration?: (memberId: string) => void | Promise<void>;
  onManageMemberLogin?: (memberId: string, username: string, initialPassword: string) => boolean | void | Promise<boolean | void>;
  onResetMemberPassword?: (userId: string, newPass: string, currentPassword?: string) => void | Promise<PasswordResetResult | boolean | void>;

  meetings: Meeting[];
  onAddMeeting: (meeting: Omit<Meeting, 'id'>) => void;
  onUpdateMeeting: (meeting: Meeting) => void;
  onToggleArchiveMeeting?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteMeeting?: (id: string, reason?: string) => void;

  resolutions: Resolution[];
  onAddResolution: (resolution: Omit<Resolution, 'id' | 'status'>) => void;
  onToggleArchiveResolution?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteResolution?: (id: string, reason?: string) => void;

  isOnline: boolean;
  onOpenReportModal?: () => void;
  /** Dues receipts decide who is listed on the roster, roll call, and attendance sheets. */
  membershipPayments?: MembershipPayment[];
  membershipYear?: number;
}

const splitBirthDate = (value: string) => {
  const [year = '', month = '', day = ''] = value.split('-');
  return { month, day, year };
};

const getBirthDateFromInputs = (month: string, day: string, year: string) => {
  if (!month && !day && !year) return '';
  if (!/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day) || !/^\d{4}$/.test(year)) return null;

  const monthNumber = Number(month);
  const dayNumber = Number(day);
  const yearNumber = Number(year);
  const daysInMonth = new Date(yearNumber, monthNumber, 0).getDate();
  if (monthNumber < 1 || monthNumber > 12 || dayNumber < 1 || dayNumber > daysInMonth || yearNumber < 1000 || yearNumber > new Date().getFullYear()) {
    return null;
  }

  return `${year}-${String(monthNumber).padStart(2, '0')}-${String(dayNumber).padStart(2, '0')}`;
};

/**
 * Compose a stored member full name from the separate personal-data inputs.
 * Follows the FAMS convention "Surname, First M." so reports can extract the
 * surname with `getSurname`/`splitName`.
 */
const buildFullName = (first: string, middle: string, surname: string) => {
  const f = first.trim();
  const m = middle.trim().replace(/\.$/, '');
  const s = surname.trim();
  if (!s) return f;
  const forename = m ? `${f} ${m[0].toUpperCase()}.` : f;
  return forename ? `${s}, ${forename}` : s;
};

export default function SecretaryView({
  members,
  pendingMembers = [],
  users = [],
  currentUser,
  currentRole,
  onAddMember,
  onUpdateMember,
  onUpdateMemberStatus,
  onToggleArchiveMember,
  onDeleteMember,
  onDeletePendingMember,
  onApproveMemberRegistration,
  onManageMemberLogin,
  onResetMemberPassword,
  meetings,
  onAddMeeting,
  onUpdateMeeting,
  onToggleArchiveMeeting,
  onDeleteMeeting,
  resolutions,
  onAddResolution,
  onToggleArchiveResolution,
  onDeleteResolution,
  isOnline,
  onOpenReportModal,
  membershipPayments = [],
  membershipYear
}: SecretaryViewProps) {
  const [activeTab, setActiveTab] = useState<'members' | 'meetings' | 'resolutions'>('members');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSitio, setSelectedSitio] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Unpaid' | 'Pending Approval' | 'Inactive'>('All');
  const [memberPage, setMemberPage] = useState(1);
  const membersPerPage = 25;
  const [selectedMeetingForPrint, setSelectedMeetingForPrint] = useState<Meeting | null>(null);
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);

  // Secretary Templates and Member Badge Modals
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [selectedMemberForBadge, setSelectedMemberForBadge] = useState<Member | null>(null);

  // Roll Call States
  const [meetingAttendanceRecord, setMeetingAttendanceRecord] = useState<Record<string, 'Present' | 'Absent' | 'Excused'>>({});
  const [rollCallMeeting, setRollCallMeeting] = useState<Meeting | null>(null);
  const [showCreateRollCall, setShowCreateRollCall] = useState(false);

  // Portal Account Setup States for Member Registration
  const [createLoginAccount, setCreateLoginAccount] = useState(true);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [hasEditedUsernameManually, setHasEditedUsernameManually] = useState(false);

  // Credential Handout Modal (after member registration)
  const [createdCredentials, setCreatedCredentials] = useState<{
    name: string;
    memberId: string;
    username: string;
    initialPassword: string;
    sitio: string;
  } | null>(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);

  // Official printable rosters (officers + member lists) — segregated exportable.
  const [showMemberLists, setShowMemberLists] = useState(false);

  // Manage / Reset Portal Login Modal (for existing members)
  const [loginManageMember, setLoginManageMember] = useState<Member | null>(null);
  const [manageUsername, setManageUsername] = useState('');
  const [managePassword, setManagePassword] = useState('');
  const [showManagePassword, setShowManagePassword] = useState(false);
  const [copiedManageCreds, setCopiedManageCreds] = useState(false);
  const [managePasswordError, setManagePasswordError] = useState('');

  // Member Form State (Registration)
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [memberFirstName, setMemberFirstName] = useState('');
  const [memberMiddleName, setMemberMiddleName] = useState('');
  const [memberSurname, setMemberSurname] = useState('');
  const [memberContact, setMemberContact] = useState('');
  const [memberSitio, setMemberSitio] = useState('Sitio Tapon');
  const [memberIdNum, setMemberIdNum] = useState('');
  const [memberRsbsa, setMemberRsbsa] = useState('');
  const [isRsbsaRegistered, setIsRsbsaRegistered] = useState(true);
  const [memberGender, setMemberGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [memberCustomGender, setMemberCustomGender] = useState('');
  const [memberBirthMonth, setMemberBirthMonth] = useState('');
  const [memberBirthDay, setMemberBirthDay] = useState('');
  const [memberBirthYear, setMemberBirthYear] = useState('');
  const [birthDateError, setBirthDateError] = useState('');
  const [loginPasswordError, setLoginPasswordError] = useState('');
  const [selectedCrops, setSelectedCrops] = useState<string[]>([]);
  const [memberAffiliations, setMemberAffiliations] = useState<MemberAffiliation[]>([]);

  // Member Edit State
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editMiddleName, setEditMiddleName] = useState('');
  const [editSurname, setEditSurname] = useState('');
  const [editContact, setEditContact] = useState('');
  const [editSitio, setEditSitio] = useState('Sitio Tapon');
  const [editMemberIdNum, setEditMemberIdNum] = useState('');
  const [editRsbsa, setEditRsbsa] = useState('');
  const [editIsRsbsa, setEditIsRsbsa] = useState(true);
  const [editGender, setEditGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [editCustomGender, setEditCustomGender] = useState('');
  const [editBirthMonth, setEditBirthMonth] = useState('');
  const [editBirthDay, setEditBirthDay] = useState('');
  const [editBirthYear, setEditBirthYear] = useState('');
  const [editSelectedCrops, setEditSelectedCrops] = useState<string[]>([]);
  const [editAffiliations, setEditAffiliations] = useState<MemberAffiliation[]>([]);

  // Meeting Form State
  const [showMeetingModal, setShowMeetingModal] = useState(false);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(new Date().toISOString().split('T')[0]);
  const [meetingLocation, setMeetingLocation] = useState('Alegria Multi-Purpose Center');
  const [meetingAttendance, setMeetingAttendance] = useState('15');
  const [meetingAgenda, setMeetingAgenda] = useState('');
  const [meetingMinutes, setMeetingMinutes] = useState('');

  // Archive & Permanent Delete modal states
  const [memberArchiveFilter, setMemberArchiveFilter] = useState<'active' | 'archived'>('active');
  const [meetingArchiveFilter, setMeetingArchiveFilter] = useState<'active' | 'archived'>('active');
  const [resolutionArchiveFilter, setResolutionArchiveFilter] = useState<'active' | 'archived'>('active');
  const [memberToArchive, setMemberToArchive] = useState<Member | null>(null);
  const [meetingToArchive, setMeetingToArchive] = useState<Meeting | null>(null);
  const [resolutionToArchive, setResolutionToArchive] = useState<Resolution | null>(null);
  const [memberToDelete, setMemberToDelete] = useState<Member | null>(null);
  const [meetingToDelete, setMeetingToDelete] = useState<Meeting | null>(null);
  const [resolutionToDelete, setResolutionToDelete] = useState<Resolution | null>(null);
  const isPresident = currentRole === 'President';

  // Resolution Form State
  const [showResModal, setShowResModal] = useState(false);
  const [resNumber, setResNumber] = useState('');
  const [resTitle, setResTitle] = useState('');
  const [resDesc, setResDesc] = useState('');
  const [resMovedBy, setResMovedBy] = useState('');
  const [resSecondedBy, setResSecondedBy] = useState('');
  const [resInFavor, setResInFavor] = useState('0');
  const [resAgainst, setResAgainst] = useState('0');
  const [resAbstain, setResAbstain] = useState('0');

  const SITIOS = [
    'Sitio Tapon',
    'Sitio Pundok 1',
    'Sitio Pundok 2',
    'Sitio Lamak',
    'Sitio Patag 1'
  ];

  const CROPS = [
    'Corn',
    'Coconut',
    'Banana',
    'Cacao',
    'Tuburan Coffee',
    'Vegetables',
    'Cassava',
    'Livestock',
    'Poultry Raising',
    'Goat Raising'
  ];

  const handleCropToggle = (crop: string) => {
    if (selectedCrops.includes(crop)) {
      setSelectedCrops(selectedCrops.filter(c => c !== crop));
    } else {
      setSelectedCrops([...selectedCrops, crop]);
    }
  };

  const handleMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const assembledName = buildFullName(memberFirstName, memberMiddleName, memberSurname);
    if (!assembledName || !memberSurname.trim()) return;

    const birthDate = getBirthDateFromInputs(memberBirthMonth, memberBirthDay, memberBirthYear);
    if (birthDate === null) {
      setBirthDateError('Enter a valid month, day, and year, or leave all three blank.');
      return;
    }
    setBirthDateError('');

    const cleanUsername = (loginUsername.trim() || assembledName.toLowerCase().trim().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '.')).toLowerCase();
    const cleanPassword = loginPassword.trim() || generateInitialPassword(cleanUsername, 'Member');
    const passwordError = createLoginAccount ? validatePasswordPolicy(cleanPassword, cleanUsername, 'Member') : null;
    if (passwordError) {
      setLoginPasswordError(passwordError);
      return;
    }
    setLoginPasswordError('');

    const resolvedMemberGender = memberGender === 'Other' ? memberCustomGender.trim() : memberGender;
    if (!resolvedMemberGender) return;

    const result = await onAddMember({
      name: assembledName,
      // Member IDs are only issued upon confirmation by the Treasurer.
      memberIdNumber: undefined,
      rsbsaNumber: memberRsbsa || undefined,
      isRsbsaRegistered: isRsbsaRegistered,
      contactNumber: memberContact || 'None',
      farmLocation: memberSitio,
      primaryCrops: selectedCrops.length > 0 ? selectedCrops : ['Vegetables'],
      gender: resolvedMemberGender,
      birthDate: birthDate || undefined,
      status: 'Inactive',
      inactiveReason: UNPAID_DUES_REASON,
      registrationStatus: 'Approved',
      affiliations: memberAffiliations.length > 0 ? memberAffiliations : undefined
    }, createLoginAccount ? {
      username: cleanUsername,
      initialPassword: cleanPassword
    } : undefined);

    if (result && !result.saved) return;
    if (createLoginAccount && (!result || result.accountCreated)) {
      setCreatedCredentials({
        name: assembledName,
        memberId: PENDING_MEMBER_ID_LABEL,
        username: cleanUsername,
        initialPassword: cleanPassword,
        sitio: memberSitio
      });
    }

    // Reset Form
    setMemberFirstName('');
    setMemberMiddleName('');
    setMemberSurname('');
    setMemberContact('');
    setMemberSitio('Sitio Tapon');
    setMemberIdNum('');
    setMemberRsbsa('');
    setIsRsbsaRegistered(true);
    setMemberGender('Male');
    setMemberCustomGender('');
    setMemberBirthMonth('');
    setMemberBirthDay('');
    setMemberBirthYear('');
    setBirthDateError('');
    setSelectedCrops([]);
    setMemberAffiliations([]);
    setLoginUsername('');
    setLoginPassword('');
    setHasEditedUsernameManually(false);
    setShowMemberModal(false);
  };

  const handleOpenEditMember = (member: Member) => {
    setEditingMember(member);
    const parsed = splitName(member.name || '');
    setEditFirstName(parsed.first || '');
    setEditMiddleName(parsed.mi || '');
    setEditSurname(parsed.surname || '');
    setEditContact(member.contactNumber || '');
    setEditSitio(member.farmLocation || 'Sitio Tapon');
    setEditMemberIdNum(member.memberIdNumber || '');
    setEditRsbsa(member.rsbsaNumber || '');
    setEditIsRsbsa(member.isRsbsaRegistered ?? true);
    if (!member.gender || member.gender === 'Male' || member.gender === 'Female') {
      setEditGender((member.gender as 'Male' | 'Female') || 'Male');
      setEditCustomGender('');
    } else {
      setEditGender('Other');
      setEditCustomGender(member.gender === 'Other' ? '' : member.gender);
    }
    const birthDateParts = splitBirthDate(member.birthDate || '');
    setEditBirthMonth(birthDateParts.month);
    setEditBirthDay(birthDateParts.day);
    setEditBirthYear(birthDateParts.year);
    setBirthDateError('');
    setEditSelectedCrops(member.primaryCrops || []);
    setEditAffiliations(member.affiliations || []);
  };

  const handleEditCropToggle = (crop: string) => {
    if (editSelectedCrops.includes(crop)) {
      setEditSelectedCrops(editSelectedCrops.filter(c => c !== crop));
    } else {
      setEditSelectedCrops([...editSelectedCrops, crop]);
    }
  };

  const handleSaveEditMember = (e: React.FormEvent) => {
    e.preventDefault();
    const assembledName = buildFullName(editFirstName, editMiddleName, editSurname);
    if (!editingMember || !assembledName || !editSurname.trim()) return;

    const birthDate = getBirthDateFromInputs(editBirthMonth, editBirthDay, editBirthYear);
    if (birthDate === null) {
      setBirthDateError('Enter a valid month, day, and year, or leave all three blank.');
      return;
    }
    setBirthDateError('');

    const resolvedEditGender = editGender === 'Other' ? editCustomGender.trim() : editGender;
    if (!resolvedEditGender) return;

    const updated: Member = {
      ...editingMember,
      name: assembledName,
      memberIdNumber: editMemberIdNum.trim() || editingMember.memberIdNumber,
      rsbsaNumber: editRsbsa.trim() || undefined,
      isRsbsaRegistered: editIsRsbsa,
      contactNumber: editContact.trim() || 'None',
      farmLocation: editSitio,
      primaryCrops: editSelectedCrops.length > 0 ? editSelectedCrops : ['Vegetables'],
      gender: resolvedEditGender,
      birthDate: birthDate || undefined,
      affiliations: editAffiliations
    };

    if (onUpdateMember) {
      onUpdateMember(updated);
    }
    setEditingMember(null);
  };

  const handleMeetingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingTitle.trim() || !meetingMinutes.trim()) return;

    // Use the compiled attendance count from the roll call if one was done, otherwise use input
    const finalCount = Object.keys(meetingAttendanceRecord).length > 0
      ? Object.values(meetingAttendanceRecord).filter(v => v === 'Present').length
      : parseInt(meetingAttendance) || 0;

    onAddMeeting({
      title: meetingTitle,
      date: meetingDate,
      location: meetingLocation,
      attendanceCount: finalCount,
      agenda: meetingAgenda,
      minutes: meetingMinutes,
      officerInCharge: `${currentRole === 'Assistant_Secretary' ? 'Assistant Secretary' : 'Secretary'} (${currentUser?.name || users.find(u => u.role === currentRole || u.role === 'Secretary')?.name || 'AFA Secretary'})`,
      attendanceRecord: Object.keys(meetingAttendanceRecord).length > 0 ? meetingAttendanceRecord : undefined
    });
    // Reset Form
    setMeetingTitle('');
    setMeetingDate(new Date().toISOString().split('T')[0]);
    setMeetingLocation('Alegria Multi-Purpose Center');
    setMeetingAttendance('15');
    setMeetingAgenda('');
    setMeetingMinutes('');
    setMeetingAttendanceRecord({});
    setShowMeetingModal(false);
  };

  const handleResSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resNumber.trim() || !resTitle.trim() || !resDesc.trim()) return;
    onAddResolution({
      resolutionNumber: resNumber,
      title: resTitle,
      description: resDesc,
      dateAgreed: new Date().toISOString().split('T')[0],
      movedBy: resMovedBy || 'General Assembly',
      secondedBy: resSecondedBy || 'General Assembly',
      voteInFavor: parseInt(resInFavor) || 0,
      voteAgainst: parseInt(resAgainst) || 0,
      voteAbstain: parseInt(resAbstain) || 0
    });
    // Reset Form
    setResNumber('');
    setResTitle('');
    setResDesc('');
    setResMovedBy('');
    setResSecondedBy('');
    setResInFavor('0');
    setResAgainst('0');
    setResAbstain('0');
    setShowResModal(false);
  };

  // Filter Members
  const currentYear = membershipYear ?? new Date().getFullYear();
  const visiblePendingMembers = pendingMembers.filter((pm) => {
    const pmId = String(pm?.id || '').trim();
    const pmName = String(pm?.name || '').trim().toLowerCase();
    return !members.some(
      (m) =>
        (pmId && m.id === pmId) ||
        (pmName && m.name.trim().toLowerCase() === pmName)
    );
  });
  const isMemberPendingSecretaryApproval = (member: Member) => {
    const linked = users.find(u =>
      u.id === member.id ||
      (member.memberIdNumber && u.memberIdNumber === member.memberIdNumber) ||
      (u.role === 'Member' && u.name.trim().toLowerCase() === member.name.trim().toLowerCase())
    );
    return (
      member.registrationStatus === 'Pending Secretary Approval' ||
      member.inactiveReason === 'Pending Secretary Approval' ||
      Boolean(linked && linked.role === 'Member' && !linked.isApproved)
    );
  };
  const activeMembers = members.filter(m => !m.isArchived);
  const archivedMembers = members.filter(m => Boolean(m.isArchived));
  const activeUsers = users.filter(u => !u.isArchived);
  const scopedMembers = memberArchiveFilter === 'active' ? activeMembers : archivedMembers;
  const activeMeetings = meetings.filter(m => !m.isArchived);
  const archivedMeetings = meetings.filter(m => Boolean(m.isArchived));
  const visibleMeetings = meetingArchiveFilter === 'active' ? activeMeetings : archivedMeetings;
  const activeResolutions = resolutions.filter(r => !r.isArchived);
  const archivedResolutions = resolutions.filter(r => Boolean(r.isArchived));
  const visibleResolutions = resolutionArchiveFilter === 'active' ? activeResolutions : archivedResolutions;

  const pendingApprovalCount = activeMembers.filter(isMemberPendingSecretaryApproval).length;
  const filteredMembers = scopedMembers.filter(member => {
    const memberCrops = Array.isArray(member.primaryCrops) ? member.primaryCrops : [];
    const matchesSearch = (member.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (member.memberIdNumber || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                          memberCrops.some(c => String(c || '').toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesSitio = selectedSitio === 'All' || (member.farmLocation || '') === selectedSitio;
    const isPending = isMemberPendingSecretaryApproval(member);
    const standing = getMembershipStanding(member, membershipPayments, currentYear);
    const matchesStatus =
      statusFilter === 'All'
        ? true
        : statusFilter === 'Pending Approval'
          ? isPending
          : statusFilter === 'Active'
            ? !isPending && standing === 'Paid'
            : statusFilter === 'Unpaid'
              ? !isPending && standing === 'Unpaid'
              : standing === 'Inactive' || isPending || standing === 'Unpaid';
    return matchesSearch && matchesSitio && matchesStatus;
  });
  const memberPageCount = Math.max(1, Math.ceil(filteredMembers.length / membersPerPage));
  const paginatedMembers = filteredMembers.slice((memberPage - 1) * membersPerPage, memberPage * membersPerPage);

  return (
    <div id="secretary-view-container" className="space-y-6">
      {/* Header and Switch Tabs */}
      <div className="flex flex-col xl:flex-row xl:justify-between xl:items-center gap-4 bg-[#1B4332] p-4 rounded-2xl border-[#143326] shadow-md">
        <div className="shrink-0">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-200" />
            <span className="text-white">Secretary Dashboard</span>
            {currentRole === 'Assistant_Secretary' && (
              <span className="text-[10px] bg-blue-100 text-blue-800 font-extrabold px-2.5 py-0.5 rounded-full border border-blue-300">
                Assistant Secretary Access
              </span>
            )}
          </h2>
          <p className="text-xs text-emerald-100 mt-1">
            Register members, draft resolutions, and compile meeting minutes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto min-w-0">
          {/* SEGREGATED EXPORTABLE — official printable officers & member rosters,
              separate from the Secretary's other document exports. */}
          <button
            id="secretary-member-lists-btn"
            type="button"
            onClick={() => setShowMemberLists(true)}
            className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-emerald-900 hover:bg-emerald-800 text-emerald-100 border border-emerald-500/40 rounded-xl shadow-sm transition-all flex-1 sm:flex-none cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>Member Lists &amp; Officers (Print)</span>
          </button>

          <button
            id="secretary-templates-btn"
            type="button"
            onClick={() => setShowTemplatesModal(true)}
            className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-[#1B4332] hover:bg-[#143326] text-white border border-emerald-500/40 rounded-xl shadow-sm transition-all flex-1 sm:flex-none cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>Document Templates</span>
          </button>

          {onOpenReportModal && (
            <button
              id="secretary-report-btn"
              type="button"
              onClick={onOpenReportModal}
              className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-black bg-[#1B4332] hover:bg-[#143326] text-white border border-[#2D6A4F] rounded-xl shadow-sm transition-all flex-1 sm:flex-none cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4 text-[#D8F3DC] shrink-0" />
              <span>Export Report</span>
            </button>
          )}

          <div className="flex bg-[#EAF4EC] p-1 rounded-xl border border-[#D5CFC1] shrink-0">
          <button
            id="tab-members"
            onClick={() => setActiveTab('members')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'members'
                ? 'bg-[#1B4332] text-white shadow-sm'
                : 'text-[#1B4332] hover:bg-[#D8F3DC]'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>Members ({activeMembers.length})</span>
          </button>
          <button
            id="tab-meetings"
            onClick={() => setActiveTab('meetings')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'meetings'
                ? 'bg-[#1B4332] text-white shadow-sm'
                : 'text-[#1B4332] hover:bg-[#D8F3DC]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Meetings ({activeMeetings.length})</span>
          </button>
          <button
            id="tab-resolutions"
            onClick={() => setActiveTab('resolutions')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'resolutions'
                ? 'bg-[#1B4332] text-white shadow-sm'
                : 'text-[#1B4332] hover:bg-[#D8F3DC]'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>Resolutions ({activeResolutions.length})</span>
          </button>
        </div>
      </div>
    </div>

      {/* OFFLINE STATUS TIPS */}
      {!isOnline && (
        <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-300 p-3.5 rounded-xl text-xs text-amber-950 shadow-xs">
          <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-extrabold text-amber-900">Offline mode:</span> You are currently working offline. Newly added members, meetings, or resolutions are saved safely on this device and will sync automatically once your internet connection is restored.
          </div>
        </div>
      )}

      {/* MEMBERS TAB */}
      {activeTab === 'members' && (
        <div id="members-tab-content" className="space-y-4">
          {/* SEPARATE PENDING REGISTRATIONS TABLE (Not yet added to official members table) */}
          <div id="pending-registrations-section" className="bg-amber-50/70 border border-amber-300 rounded-2xl p-4 space-y-3 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <Clock className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-extrabold text-amber-950 flex items-center gap-2">
                    <span>Pending Member Registrations ({visiblePendingMembers.length})</span>
                    <span className="text-[10px] font-mono bg-amber-200/80 text-amber-950 px-2 py-0.5 rounded-full border border-amber-400">
                      Separate Queue • Not Yet in Official Members Roster
                    </span>
                  </h3>
                  <p className="text-xs text-amber-900 mt-0.5">
                    Membership opens every <strong>January (January 1 – January 31)</strong> for the annual <strong>January 31 DOLE Official Roster report</strong>. New registrations stay in this separate <strong>Pending Members</strong> table with no Member ID until (1) the Secretary approves the application and (2) the Treasurer confirms their PHP 145.00 payment before January 31.
                  </p>
                </div>
              </div>
            </div>

            {visiblePendingMembers.length === 0 ? (
              <div className="bg-white/80 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 font-medium">
                No pending member registrations right now. All confirmed members are listed in the official Members table below.
              </div>
            ) : (
              <div className="bg-white border border-amber-300 rounded-xl overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-amber-100/80 border-b border-amber-300 text-amber-950 font-extrabold uppercase tracking-wider">
                        <th className="px-3 py-2.5">Applicant Name</th>
                        <th className="px-3 py-2.5">Member ID</th>
                        <th className="px-3 py-2.5">Sitio &amp; Contact</th>
                        <th className="px-3 py-2.5">Crops / Livestock</th>
                        <th className="px-3 py-2.5">Onboarding Stage</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-200 text-[#1B4332]">
                      {visiblePendingMembers.map((pm) => {
                        const needsSecApproval = pm.registrationStatus === 'Pending Secretary Approval';
                        return (
                          <tr key={pm.id} className="hover:bg-amber-50/50">
                            <td className="px-3 py-2.5">
                              <span className="font-extrabold text-[#1B4332] text-sm">{pm.name}</span>
                              <span className="block text-[10px] font-mono text-[#4A5F57]">
                                Applied: {pm.joinedDate || 'Recent'}{pm.username ? ` • @${pm.username}` : ''}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded font-mono font-bold text-[10px]">
                                Pending Treasurer Confirmation
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="font-semibold block">{pm.farmLocation}</span>
                              <span className="text-[10px] font-mono text-[#4A5F57]">{pm.contactNumber || 'None'}</span>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {(pm.primaryCrops || []).map((crop, idx) => (
                                  <span key={idx} className="bg-[#FAF8F5] text-[#1B4332] text-[10px] px-2 py-0.5 rounded-full border border-[#D5CFC1]">
                                    {crop}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              {needsSecApproval ? (
                                <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-extrabold text-[10px] uppercase">
                                  <Clock className="w-3 h-3" /> Step 1: Pending Secretary Approval
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 bg-sky-100 text-sky-900 border border-sky-300 px-2 py-0.5 rounded-full font-extrabold text-[10px] uppercase">
                                  <CheckCircle2 className="w-3 h-3" /> Step 2: Awaiting Treasurer Fee &amp; ID
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {needsSecApproval && onApproveMemberRegistration && (
                                  <button
                                    id={`approve-pending-member-${pm.id}`}
                                    type="button"
                                    onClick={() => void onApproveMemberRegistration(pm.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shadow-xs"
                                    title="Approve registration and forward to Treasurer for membership fee confirmation"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Approve Application</span>
                                  </button>
                                )}
                                {onDeletePendingMember && (
                                  <button
                                    id={`delete-pending-member-${pm.id}`}
                                    type="button"
                                    onClick={() => onDeletePendingMember(pm.id)}
                                    className="text-rose-600 hover:text-rose-800 p-1.5 rounded-lg hover:bg-rose-50 border border-rose-200 transition-all inline-flex items-center justify-center cursor-pointer"
                                    title="Remove pending registration"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F5FAF6] border border-[#D5CFC1] rounded-xl px-3.5 py-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => { setMemberArchiveFilter('active'); setMemberPage(1); }}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${memberArchiveFilter === 'active' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
              >
                Active Members ({activeMembers.length})
              </button>
              <button
                type="button"
                onClick={() => { setMemberArchiveFilter('archived'); setMemberPage(1); }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${memberArchiveFilter === 'archived' ? 'bg-amber-700 text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Archived ({archivedMembers.length})</span>
              </button>
            </div>
            <span className="text-[11px] text-[#4A5F57]">
              Archiving preserves membership payment &amp; DOLE history. Only the President may permanently delete archived records.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row justify-between gap-3">
            <div className="flex flex-wrap gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  placeholder="Search members, IDs, crops, or livestock..."
                  value={searchTerm}
                  onChange={(e) => { setSearchTerm(e.target.value); setMemberPage(1); }}
                  className="w-full pl-9 pr-4 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder:text-[#4A5F57] focus:outline-none focus:border-emerald-500"
                />
              </div>
              <select
                value={selectedSitio}
                onChange={(e) => { setSelectedSitio(e.target.value); setMemberPage(1); }}
                className="px-3 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-500"
              >
                <option value="All">All Sitios</option>
                {SITIOS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value as any); setMemberPage(1); }}
                aria-label="Filter members by status"
                className="px-3 py-2 text-sm font-bold bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-500"
              >
                <option value="All">All Statuses ({scopedMembers.length})</option>
                <option value="Active">Active / Fee Paid</option>
                <option value="Unpaid">Unpaid Membership Fee</option>
                <option value="Pending Approval">Pending Secretary Approval ({pendingApprovalCount})</option>
                <option value="Inactive">Inactive / Unpaid</option>
              </select>
            </div>

            <button
              id="add-member-btn"
              onClick={() => setShowMemberModal(true)}
              className="flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-sm transition-all"
            >
              <UserPlus className="w-4 h-4" />
              <span>Register Farmer</span>
            </button>
          </div>

          <div className="bg-[#F7F4EF] border border-[#D5CFC1] rounded-2xl overflow-hidden shadow-lg">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[940px] table-auto text-left border-collapse">
                <thead>
                  <tr className="bg-[#F0EAE1] border-b border-[#D5CFC1] text-[#4A5F57] text-xs font-semibold uppercase tracking-wider">
                    <th className="min-w-[230px] px-3 py-3">Farmer Name & ID</th>
                    <th className="min-w-[125px] px-3 py-3">RSBSA Status</th>
                    <th className="min-w-[125px] px-3 py-3">Sitio / Location</th>
                    <th className="min-w-[155px] px-3 py-3">Crops & Livestock</th>
                    <th className="min-w-[105px] px-3 py-3 whitespace-nowrap">Portal Login</th>
                    <th className="sticky right-0 z-10 min-w-[200px] bg-[#F0EAE1] border-l border-[#D5CFC1]/80 px-3 py-3 text-right whitespace-nowrap shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.2)]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D5CFC1] text-[#1B4332] text-sm">
                  {filteredMembers.length > 0 ? (
                    paginatedMembers.map((member) => {
                      const linkedUser = users.find(u =>
                        u.id === member.id ||
                        (member.memberIdNumber && u.memberIdNumber === member.memberIdNumber) ||
                        u.name.toLowerCase() === member.name.toLowerCase()
                      );

                      return (
                      <tr key={member.id} className="group hover:bg-[#EAF4EC]/60 transition-colors">
                        <td className="px-3 py-4 font-semibold text-[#1B4332]">
                          <div className="flex items-center gap-2">
                            <span>{member.name}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-[#3A4A42] font-mono mt-0.5 flex-wrap">
                            {hasAssignedMemberId(member.memberIdNumber) ? (
                              <span className="text-emerald-700 font-bold">{member.memberIdNumber}</span>
                            ) : (
                              <span className="text-amber-800 bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded font-bold">
                                ID: Pending Treasurer Confirmation
                              </span>
                            )}
                            <span>•</span>
                            <span>Joined: {member.joinedDate || 'Recent'}</span>
                            {(() => {
                              if (isMemberPendingSecretaryApproval(member)) {
                                return (
                                  <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.5 rounded font-bold uppercase">
                                    <Clock className="w-2.5 h-2.5" /> Step 1: Pending Secretary Approval
                                  </span>
                                );
                              }
                              // The authoritative roster status is the dues ledger for the
                              // year, not the stored flag.
                              const standing = getMembershipStanding(member, membershipPayments, membershipYear ?? new Date().getFullYear());
                              if (standing === 'Paid') {
                                return (
                                  <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 rounded font-bold uppercase">
                                    <CheckCircle2 className="w-2.5 h-2.5" /> In {membershipYear ?? new Date().getFullYear()} DOLE Roster • Fee Paid
                                  </span>
                                );
                              }
                              if (standing === 'Inactive') {
                                return (
                                  <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 border border-slate-300 px-1.5 py-0.5 rounded font-bold uppercase" title={member.inactiveReason}>
                                    <XCircle className="w-2.5 h-2.5" /> {member.inactiveReason || 'Not in DOLE Roster'}
                                  </span>
                                );
                              }
                              return (
                                <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-800 border border-rose-300 px-1.5 py-0.5 rounded font-bold uppercase">
                                  <AlertCircle className="w-2.5 h-2.5" /> Unpaid • Excluded from Jan 31 DOLE Roster
                                </span>
                              );
                            })()}
                          </div>
                        </td>
                        <td className="px-3 py-4">
                          <div className="space-y-1">
                            {member.isRsbsaRegistered ? (
                              <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-800 border border-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full" title={member.rsbsaNumber}>
                                <ShieldCheck className="w-3 h-3 text-emerald-700" />
                                <span>{member.rsbsaNumber ? member.rsbsaNumber.substring(0, 14) + '...' : 'RSBSA Reg.'}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 bg-slate-100 text-[#1B4332] text-[10px] font-semibold px-2 py-0.5 rounded-full">
                                <span>Unregistered</span>
                              </span>
                            )}
                            {member.affiliations && member.affiliations.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {member.affiliations.map(aff => (
                                  <span
                                    key={aff.id}
                                    className="inline-flex items-center gap-1 text-[9px] font-bold bg-[#EAF4EC] text-[#1B4332] px-1.5 py-0.5 rounded border border-[#2D6A4F]/30"
                                    title={`${aff.name}${aff.idNumber ? ` (${aff.idNumber})` : ''}`}
                                  >
                                    <span>{aff.name}</span>
                                    {aff.idNumber && <span className="text-[#BF360C] font-mono font-black">#{aff.idNumber}</span>}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-4">
                          <div className="flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[#4A5F57]" />
                            <span>{member.farmLocation || 'Unassigned'}</span>
                          </div>
                        </td>
                        <td className="px-3 py-4">
                          <div className="flex flex-wrap gap-1">
                            {(Array.isArray(member.primaryCrops) ? member.primaryCrops : []).map((crop, idx) => (
                              <span key={idx} className="bg-white text-[#1B4332] text-[10px] px-2 py-0.5 rounded-full border border-[#D5CFC1]">
                                {crop}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-4">
                          {linkedUser ? (
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 bg-[#EAF4EC] text-[#1B4332] border border-[#2D6A4F] px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold">
                                •••
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setLoginManageMember(member);
                                  setManageUsername(linkedUser.username);
                                  setManagePassword(generateInitialPassword(linkedUser.username, 'Member'));
                                }}
                                className="inline-flex items-center justify-center bg-[#EAF4EC] hover:bg-[#D7EBDD] text-[#1B4332] border border-[#2D6A4F] p-2 rounded-lg transition-colors cursor-pointer"
                                title="Manage Portal Login"
                                aria-label={`Manage portal login for ${member.name}`}
                              >
                                <KeyRound className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setLoginManageMember(member);
                                const gen = member.name.toLowerCase().trim().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '.');
                                setManageUsername(gen);
                                setManagePassword(generateInitialPassword(gen, 'Member'));
                              }}
                              className="inline-flex items-center gap-1 bg-[#1B4332] hover:bg-[#143326] text-white border border-[#2D6A4F] px-2 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer"
                              title="Create portal login for this member"
                              aria-label={`Create portal login for ${member.name}`}
                            >
                              <UserPlus className="w-4 h-4" />
                            </button>
                          )}
                        </td>

                        <td className="sticky right-0 z-10 min-w-[200px] bg-[#F7F4EF] group-hover:bg-[#EEF6F0] border-l border-[#D5CFC1]/80 px-3 py-4 text-right whitespace-nowrap shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.2)] transition-colors">
                          <div className="inline-flex items-center justify-end gap-1.5 flex-nowrap">
                            {isMemberPendingSecretaryApproval(member) && onApproveMemberRegistration && (
                              <button
                                id={`approve-member-${member.id}`}
                                type="button"
                                onClick={() => void onApproveMemberRegistration(member.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shadow-xs"
                                title="Approve self-registered farmer (then Treasurer approves membership fee)"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                            )}
                            {!member.isArchived ? (
                              <>
                                <button
                                  id={`edit-member-${member.id}`}
                                  onClick={() => handleOpenEditMember(member)}
                                  className="text-[#1B4332] hover:text-[#143326] p-1.5 rounded-lg hover:bg-[#EAF4EC] border border-[#D5CFC1] transition-all inline-flex items-center justify-center cursor-pointer"
                                  title="Edit farmer details and other IDs"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  id={`badge-member-${member.id}`}
                                  onClick={() => setSelectedMemberForBadge(member)}
                                  className="text-[#1B4332] hover:text-[#143326] p-1.5 rounded-lg hover:bg-[#EAF4EC] border border-[#D5CFC1] transition-all inline-flex items-center justify-center cursor-pointer"
                                  title="Print Member ID Badge"
                                >
                                  <Award className="w-4 h-4" />
                                </button>
                                {onToggleArchiveMember && (
                                  <button
                                    id={`archive-member-${member.id}`}
                                    type="button"
                                    onClick={() => setMemberToArchive(member)}
                                    className="text-amber-800 hover:text-amber-950 px-2 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 transition-all inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                                    title="Archive member (preserves dues & roster history)"
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                    <span>Archive</span>
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                {onToggleArchiveMember && (
                                  <button
                                    id={`restore-member-${member.id}`}
                                    type="button"
                                    onClick={() => onToggleArchiveMember(member.id, false)}
                                    className="text-emerald-800 hover:text-emerald-950 px-2 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 transition-all inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                                    title="Restore member to active roster"
                                  >
                                    <ArchiveRestore className="w-3.5 h-3.5" />
                                    <span>Restore</span>
                                  </button>
                                )}
                                {isPresident && onDeleteMember && (
                                  <button
                                    id={`delete-member-${member.id}`}
                                    type="button"
                                    onClick={() => setMemberToDelete(member)}
                                    className="text-rose-600 hover:text-rose-800 p-1.5 rounded-lg hover:bg-rose-50 border border-rose-200 transition-all inline-flex items-center justify-center cursor-pointer"
                                    title="Permanently delete archived member (President Only)"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                        No farmers found matching search criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {filteredMembers.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-[#D5CFC1] bg-white px-4 py-3 text-xs text-[#4A5F57] sm:flex-row sm:items-center sm:justify-between">
                <span>Showing {(memberPage - 1) * membersPerPage + 1}–{Math.min(memberPage * membersPerPage, filteredMembers.length)} of {filteredMembers.length} farmers</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setMemberPage(page => Math.max(1, page - 1))} disabled={memberPage === 1} className="rounded-lg border-[#D5CFC1] px-3 py-1.5 font-semibold text-[#1B4332] disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
                  <span>Page {memberPage} of {memberPageCount}</span>
                  <button type="button" onClick={() => setMemberPage(page => Math.min(memberPageCount, page + 1))} disabled={memberPage >= memberPageCount} className="rounded-lg border-[#D5CFC1] px-3 py-1.5 font-semibold text-[#1B4332] disabled:cursor-not-allowed disabled:opacity-40">Next</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MEETINGS TAB */}
      {activeTab === 'meetings' && (
        <div id="meetings-tab-content" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#1B4332]">Past Assemblies & Meetings</h3>
            <div className="flex flex-wrap gap-2.5">
              <button
                id="print-blank-attendance-btn"
                onClick={() => setShowAttendanceModal(true)}
                className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#F7F4EF] hover:bg-[#EAF4EC] text-[#1B4332] rounded-xl border border-[#D5CFC1] shadow-sm transition-all cursor-pointer"
              >
                <Printer className="w-4 h-4 text-[#1B4332]" />
                <span>Download Attendance Sheet</span>
              </button>

              <button
                id="log-meeting-btn"
                onClick={() => setShowMeetingModal(true)}
                className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-sm transition-all"
              >
                <Calendar className="w-4 h-4" />
                <span>Log Meeting Minutes</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-[#F5FAF6] border border-[#D5CFC1] rounded-xl px-3 py-2">
            <button
              type="button"
              onClick={() => setMeetingArchiveFilter('active')}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${meetingArchiveFilter === 'active' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
            >
              Active ({activeMeetings.length})
            </button>
            <button
              type="button"
              onClick={() => setMeetingArchiveFilter('archived')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${meetingArchiveFilter === 'archived' ? 'bg-amber-700 text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Archived ({archivedMeetings.length})</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {visibleMeetings.map((meeting) => {
              const rec = meeting.attendanceRecord || {};
              const present = Object.values(rec).filter(v => v === 'Present').length;
              const absent = Object.values(rec).filter(v => v === 'Absent').length;
              const excused = Object.values(rec).filter(v => v === 'Excused').length;

              return (
                <div key={meeting.id} className="bg-[#F7F4EF] border border-[#D5CFC1] rounded-2xl p-5 hover:border-[#2D6A4F] transition-all shadow-md">
                  <div className="flex flex-col sm:flex-row justify-between gap-3 border-b border-[#D5CFC1] pb-3 mb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-bold text-[#1B4332]">{meeting.title}</h4>
                        {meeting.minutesApprovalStatus === 'Approved' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                            <CheckCircle2 className="w-3 h-3" /> President Approved
                          </span>
                        ) : meeting.minutesApprovalStatus === 'Returned' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
                            <AlertCircle className="w-3 h-3" /> Returned
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                            <Clock className="w-3 h-3" /> Pending President Approval
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#3A4A42] mt-1">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-[#4A5F57]" />
                          {meeting.date}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#4A5F57]" />
                          {meeting.location}
                        </span>
                        <span className="font-semibold text-[#1B4332]">
                          {meeting.attendanceCount} Attendees present
                        </span>

                        {meeting.attendanceRecord && (
                          <div className="flex items-center gap-1.5 text-[10px] bg-[#EAF4EC] px-2 py-0.5 rounded-lg border border-[#D5CFC1] font-sans">
                            <span className="text-[#3A4A42] uppercase font-semibold text-[9px]">Roll Call:</span>
                            <span className="text-[#1B4332] font-bold">Present: {present}</span>
                            <span className="text-[#3A4A42]">•</span>
                            <span className="text-rose-700 font-bold">Absent: {absent}</span>
                            <span className="text-[#3A4A42]">•</span>
                            <span className="text-amber-700 font-bold">Excused: {excused}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-row sm:flex-col items-start sm:items-end gap-2.5 shrink-0">
                      <span className="text-xs font-mono text-[#3A4A42] bg-[#EAF4EC] px-2.5 py-1.5 rounded-lg border border-[#D5CFC1]">
                        Recorded: {meeting.officerInCharge}
                      </span>
                      <div className="flex gap-2 w-full">
                        <button
                          id={`roll-call-btn-${meeting.id}`}
                          onClick={() => setRollCallMeeting(meeting)}
                          className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#EAF4EC] hover:bg-[#D8F3DC] text-[#1B4332] text-xs font-bold rounded-lg transition-all cursor-pointer border border-[#D5CFC1] shadow-sm"
                          title="Record / Edit digital attendance roll call for this assembly"
                        >
                          <UserCheck className="w-3.5 h-3.5 text-[#1B4332]" />
                          <span>{meeting.attendanceRecord ? 'Edit Roll Call' : 'Record Roll Call'}</span>
                        </button>
                        <button
                          id={`print-meeting-btn-${meeting.id}`}
                          onClick={() => setSelectedMeetingForPrint(meeting)}
                          className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg transition-all cursor-pointer shadow-sm border border-emerald-500/10"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print Minutes</span>
                        </button>
                        {!meeting.isArchived ? (
                          onToggleArchiveMeeting && (
                            <button
                              id={`archive-meeting-btn-${meeting.id}`}
                              type="button"
                              onClick={() => setMeetingToArchive(meeting)}
                              className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold rounded-lg transition-all cursor-pointer border border-amber-300"
                              title="Archive meeting record"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>Archive</span>
                            </button>
                          )
                        ) : (
                          <>
                            {onToggleArchiveMeeting && (
                              <button
                                id={`restore-meeting-btn-${meeting.id}`}
                                type="button"
                                onClick={() => onToggleArchiveMeeting(meeting.id, false)}
                                className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold rounded-lg transition-all cursor-pointer border border-emerald-300"
                                title="Restore meeting record"
                              >
                                <ArchiveRestore className="w-3.5 h-3.5" />
                                <span>Restore</span>
                              </button>
                            )}
                            {isPresident && onDeleteMeeting && (
                              <button
                                id={`delete-meeting-btn-${meeting.id}`}
                                type="button"
                                onClick={() => setMeetingToDelete(meeting)}
                                className="flex items-center justify-center p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-lg transition-all cursor-pointer border border-rose-200"
                                title="Permanently delete archived meeting (President Only)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-[#EAF4EC] p-3.5 rounded-xl border border-[#D5CFC1]">
                    <h5 className="text-xs font-bold text-[#1B4332] uppercase tracking-wide mb-1.5">Meeting Agenda</h5>
                    <p className="text-sm text-[#1B4332] whitespace-pre-line leading-relaxed">{meeting.agenda}</p>
                  </div>
                  <div className="bg-[#EAF4EC] p-3.5 rounded-xl border border-[#D5CFC1]">
                    <h5 className="text-xs font-bold text-[#1B4332] uppercase tracking-wide mb-1.5">Minutes of Discussion</h5>
                    <p className="text-sm text-[#1B4332] whitespace-pre-line leading-relaxed">{meeting.minutes}</p>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* RESOLUTIONS TAB */}
      {activeTab === 'resolutions' && (
        <div id="resolutions-tab-content" className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#1B4332]">Association Resolutions</h3>
            <button
              id="draft-res-btn"
              onClick={() => setShowResModal(true)}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-sm transition-all"
            >
              <FilePlus className="w-4 h-4" />
              <span>Draft Resolution</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-[#F5FAF6] border border-[#D5CFC1] rounded-xl px-3 py-2">
            <button
              type="button"
              onClick={() => setResolutionArchiveFilter('active')}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${resolutionArchiveFilter === 'active' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
            >
              Active ({activeResolutions.length})
            </button>
            <button
              type="button"
              onClick={() => setResolutionArchiveFilter('archived')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${resolutionArchiveFilter === 'archived' ? 'bg-amber-700 text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Archived ({archivedResolutions.length})</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {visibleResolutions.map((res) => (
              <div key={res.id} className="bg-[#F7F4EF] border border-[#D5CFC1] rounded-2xl p-5 flex flex-col justify-between shadow-md relative overflow-hidden">
                <div className={`absolute top-0 right-0 h-1.5 w-full ${res.status === 'Approved' ? 'bg-emerald-600' : 'bg-amber-500'}`} />
                <div>
                  <div className="flex justify-between items-start gap-2 mb-2">
                    <span className="text-xs font-mono font-bold text-[#1B4332] bg-[#EAF4EC] px-2.5 py-1 rounded-lg border border-[#D5CFC1]">
                      {res.resolutionNumber}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className={`text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full ${
                        res.status === 'Approved'
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : 'bg-amber-100 text-amber-800 border border-amber-300'
                      }`}>
                        {res.status}
                      </span>
                      {!res.isArchived ? (
                        onToggleArchiveResolution && (
                          <button
                            id={`archive-resolution-btn-${res.id}`}
                            type="button"
                            onClick={() => setResolutionToArchive(res)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors cursor-pointer"
                            title="Archive resolution"
                          >
                            <Archive className="w-3 h-3" />
                            <span>Archive</span>
                          </button>
                        )
                      ) : (
                        <>
                          {onToggleArchiveResolution && (
                            <button
                              id={`restore-resolution-btn-${res.id}`}
                              type="button"
                              onClick={() => onToggleArchiveResolution(res.id, false)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors cursor-pointer"
                              title="Restore resolution"
                            >
                              <ArchiveRestore className="w-3 h-3" />
                              <span>Restore</span>
                            </button>
                          )}
                          {isPresident && onDeleteResolution && (
                            <button
                              id={`delete-resolution-btn-${res.id}`}
                              type="button"
                              onClick={() => setResolutionToDelete(res)}
                              className="p-1 text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                              title="Permanently delete archived resolution (President Only)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <h4 className="text-base font-bold text-[#1B4332] mt-2 leading-snug">{res.title}</h4>
                  <p className="text-xs text-[#3A4A42] mt-1">Date Agreed: {res.dateAgreed}</p>

                  <p className="text-sm text-[#1B4332] mt-3 bg-[#EAF4EC] p-3 rounded-xl leading-relaxed italic border border-[#D5CFC1]">
                    "{res.description}"
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#D5CFC1] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="block text-[#3A4A42]">Mover / Seconder:</span>
                    <span className="text-[#1B4332] font-medium">Moved by {res.movedBy}</span>
                    <span className="block text-[#1B4332] font-normal">Seconded by {res.secondedBy}</span>
                  </div>
                  <div className="bg-[#EAF4EC] p-2 rounded-lg border border-[#D5CFC1] flex justify-around text-center shrink-0">
                    <div>
                      <span className="block text-[9px] text-[#1B4332] font-bold uppercase">In Favor</span>
                      <span className="text-sm font-semibold text-[#1B4332] font-mono">{res.voteInFavor}</span>
                    </div>
                    <div className="h-6 w-[1px] bg-[#D5CFC1]" />
                    <div>
                      <span className="block text-[9px] text-rose-700 font-bold uppercase">Against</span>
                      <span className="text-sm font-semibold text-[#1B4332] font-mono">{res.voteAgainst}</span>
                    </div>
                    <div className="h-6 w-[1px] bg-[#D5CFC1]" />
                    <div>
                      <span className="block text-[9px] text-[#3A4A42] font-bold uppercase">Abstain</span>
                      <span className="text-sm font-semibold text-[#1B4332] font-mono">{res.voteAbstain}</span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MEMBER MODAL - Compact and Scrollable */}
      {showMemberModal && (
        <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm z-50 overflow-y-auto p-2 sm:p-4 flex items-start justify-center animate-fade-in">
          <div className="bg-white border border-slate-300 w-full max-w-4xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto">
            <div className="bg-[#EAF4EC] px-4 py-2.5 sm:px-5 sm:py-3 border-b border-[#D5CFC1] flex justify-between items-center shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-[#1B4332] flex items-center justify-center text-white shrink-0">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-[#1B4332] text-sm leading-tight">Register Association Farmer</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMemberModal(false)}
                className="text-[#1B4332] hover:text-rose-600 text-lg font-bold p-1 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer"
                aria-label="Close"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleMemberSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 text-left overscroll-contain scrollbar-thin scrollbar-thumb-slate-300">
                {/* Farmer Name & Member ID */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">First Name</label>
                      <input
                        type="text"
                        required
                        value={memberFirstName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMemberFirstName(val);
                          if (!hasEditedUsernameManually) {
                            const assembled = buildFullName(val, memberMiddleName, memberSurname);
                            const generated = assembled.toLowerCase().trim().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '.');
                            setLoginUsername(generated);
                          }
                        }}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Middle Name</label>
                      <input
                        type="text"
                        value={memberMiddleName}
                        onChange={(e) => setMemberMiddleName(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Surname</label>
                      <input
                        type="text"
                        required
                        value={memberSurname}
                        onChange={(e) => setMemberSurname(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Member ID Code</label>
                    <input
                      type="text"
                      readOnly
                      value={PENDING_MEMBER_ID_LABEL}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-amber-50 border border-amber-300 rounded-xl text-amber-900 font-mono font-bold cursor-not-allowed"
                    />
                    <p className="text-[10px] text-[#4A5F57] mt-1">
                      Official AFA Member ID is issued automatically upon Treasurer confirmation of the membership fee.
                    </p>
                  </div>
                </div>

                {/* Contact Number & Sitio Location */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Contact Number</label>
                    <input
                      type="text"
                      value={memberContact}
                      onChange={(e) => setMemberContact(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Sitio (Farm Location)</label>
                    <select
                      value={memberSitio}
                      onChange={(e) => setMemberSitio(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                    >
                      {SITIOS.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                </div>

                {/* Gender & Birth Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <div>
                      <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Gender</label>
                      <select
                        value={memberGender}
                        onChange={(e) => {
                          const next = e.target.value as any;
                          setMemberGender(next);
                          if (next !== 'Other') setMemberCustomGender('');
                        }}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                      >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    {memberGender === 'Other' && (
                      <div>
                        <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Specify Gender</label>
                        <input
                          type="text"
                          required
                          maxLength={20}
                          value={memberCustomGender}
                          onChange={(e) => setMemberCustomGender(e.target.value)}
                          placeholder="Specify gender..."
                          className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                        />
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[#1B4332]">Birth Date (Optional)</label>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="text-xs font-semibold text-[#3A4A42]">Month
                        <input type="text" inputMode="numeric" maxLength={2} placeholder="MM" aria-label="Birth month" value={memberBirthMonth} onChange={(e) => { setMemberBirthMonth(e.target.value); setBirthDateError(''); }} className="mt-1 w-full min-w-0 px-3 py-3 text-base bg-white border border-[#D5CFC1] rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]" />
                      </label>
                      <label className="text-xs font-semibold text-[#3A4A42]">Day
                        <input type="text" inputMode="numeric" maxLength={2} placeholder="DD" aria-label="Birth day" value={memberBirthDay} onChange={(e) => { setMemberBirthDay(e.target.value); setBirthDateError(''); }} className="mt-1 w-full min-w-0 px-3 py-3 text-base bg-white border border-[#D5CFC1] rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]" />
                      </label>
                      <label className="text-xs font-semibold text-[#3A4A42]">Year
                        <input type="text" inputMode="numeric" maxLength={4} placeholder="YYYY" aria-label="Birth year" value={memberBirthYear} onChange={(e) => { setMemberBirthYear(e.target.value); setBirthDateError(''); }} className="mt-1 w-full min-w-0 px-3 py-3 text-base bg-white border border-[#D5CFC1] rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]" />
                      </label>
                    </div>
                    {birthDateError && <p role="alert" className="text-sm text-red-700">{birthDateError}</p>}
                  </div>
                </div>

                {/* Farmer IDs and Affiliations */}
                <div className="p-3 bg-[#EAF4EC] rounded-xl border border-[#D5CFC1] space-y-3">
                  <h4 className="text-xs font-bold text-[#1B4332] uppercase flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#2D6A4F]" />
                    <span>Farmer IDs & Affiliations</span>
                  </h4>
                  <div>
                    <label className="block text-[10px] font-bold text-[#1B4332] uppercase mb-1">RSBSA Registration</label>
                    <select
                      value={isRsbsaRegistered ? 'Registered' : 'Not Registered'}
                      onChange={(e) => setIsRsbsaRegistered(e.target.value === 'Registered')}
                      className="px-2 py-1.5 text-xs border border-[#D5CFC1] rounded-lg bg-white text-[#1B4332] font-semibold focus:outline-none focus:border-[#2D6A4F] cursor-pointer"
                    >
                      <option value="Not Registered">Not Registered</option>
                      <option value="Registered">Registered</option>
                    </select>
                  </div>
                  {isRsbsaRegistered && (
                    <input
                      type="text"
                      value={memberRsbsa}
                      onChange={(e) => setMemberRsbsa(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#D5CFC1] rounded-lg text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F]"
                    />
                  )}
                  <AffiliationManager
                    affiliations={memberAffiliations}
                    onChange={setMemberAffiliations}
                  />
                </div>

                {/* Crops & Livestock */}
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1.5 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-[#2D6A4F]" />
                    Primary Crops & Livestock Products
                  </label>
                  <div className="grid grid-cols-2 gap-2 bg-white p-2.5 rounded-xl border border-[#D5CFC1] max-h-28 overflow-y-auto">
                    {CROPS.map((crop) => (
                      <label key={crop} className="flex items-center gap-2 cursor-pointer text-[#1B4332] text-xs font-medium hover:text-[#2D6A4F]">
                        <input
                          type="checkbox"
                          checked={selectedCrops.includes(crop)}
                          onChange={() => handleCropToggle(crop)}
                          className="rounded border-slate-300 bg-white text-[#2D6A4F] focus:ring-0 focus:ring-offset-0"
                        />
                        <span className="truncate">{crop}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Portal Login Credentials Section */}
                <div className="p-3 bg-[#EAF4EC] rounded-xl border border-[#D5CFC1] space-y-2.5">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-2">
                      <Key className="w-4 h-4 text-[#2D6A4F]" />
                      <div>
                        <h4 className="text-xs font-bold text-[#1B4332] uppercase tracking-wider">Member Portal Account</h4>
                        <p className="text-[10px] sm:text-[11px] text-[#3A4A42]">Direct login credentials issued by the Secretary</p>
                      </div>
                    </div>
                    <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-[#2D6A4F]">
                      <input
                        type="checkbox"
                        checked={createLoginAccount}
                        onChange={(e) => setCreateLoginAccount(e.target.checked)}
                        className="rounded border-[#D5CFC1] bg-white text-[#2D6A4F] focus:ring-0"
                      />
                      <span>Create Login</span>
                    </label>
                  </div>

                  {createLoginAccount && (
                    <div className="space-y-2.5 pt-2 border-t border-[#D5CFC1] animate-fade-in">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-[#1B4332] uppercase mb-1">
                            Portal Username
                          </label>
                          <div className="relative">
                            <span className="absolute left-2.5 top-2 text-xs text-slate-400 font-mono">@</span>
                            <input
                              type="text"
                              required={createLoginAccount}
                              value={loginUsername}
                              onChange={(e) => {
                                setLoginUsername(e.target.value);
                                setHasEditedUsernameManually(true);
                              }}
                              className="w-full pl-6 pr-2.5 py-1.5 text-xs bg-white border border-[#D5CFC1] rounded-lg text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F]"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between items-center mb-1">
                            <label className="block text-[11px] font-bold text-[#1B4332] uppercase">
                              Initial Password
                            </label>
                            <button
                              type="button"
                              onClick={() => setLoginPassword(generateInitialPassword(loginUsername || buildFullName(memberFirstName, memberMiddleName, memberSurname), 'Member'))}
                              className="text-[10px] text-[#2D6A4F] hover:underline font-bold cursor-pointer"
                            >
                              Generate
                            </button>
                          </div>
                          <div className="relative">
                            <input
                              type={showLoginPassword ? 'text' : 'password'}
                              required={createLoginAccount}
                              value={loginPassword}
                              onChange={(e) => { setLoginPassword(e.target.value); setLoginPasswordError(''); }}
                              className="w-full pl-2.5 pr-8 py-1.5 text-xs bg-white border border-[#D5CFC1] rounded-lg text-slate-900 font-mono focus:outline-none focus:border-[#2D6A4F]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowLoginPassword(!showLoginPassword)}
                              className="absolute right-2 top-1.5 text-slate-500 hover:text-slate-700"
                            >
                              {showLoginPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                          <p className="mt-1 text-[10px] text-slate-600">12+ chars, upper/lowercase, number, symbol; no username, role, “password”, 12345 or qwerty.</p>
                          {loginPasswordError && <p role="alert" className="text-[10px] text-red-700">{loginPasswordError}</p>}
                        </div>
                      </div>

                    </div>
                  )}
                </div>
              </div>

              {/* Fixed Bottom Action Footer */}
              <div className="shrink-0 bg-[#F7F4EF] px-4 py-2.5 sm:px-5 border-t border-[#D5CFC1] flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowMemberModal(false)}
                  className="flex-1 py-2 text-xs sm:text-sm font-semibold bg-white border border-[#B8CDBE] hover:bg-[#F5F8F4] text-[#1B4332] rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 text-xs sm:text-sm font-semibold bg-[#2D6A4F] hover:bg-[#1B4332] text-white rounded-xl shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Registration</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MEMBER MODAL */}
      {editingMember && (
        <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm z-50 overflow-y-auto p-2 sm:p-4 flex items-start justify-center animate-fade-in">
          <div className="bg-white border border-slate-300 w-full max-w-4xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto">
            <div className="bg-[#EAF4EC] px-4 py-2.5 sm:px-5 sm:py-3 border-b border-[#D5CFC1] flex justify-between items-center shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-[#1B4332] flex items-center justify-center text-white shrink-0">
                  <Edit3 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-[#1B4332] text-sm leading-tight">Edit Farmer Information & IDs</h3>
                  <p className="text-[10px] text-[#3A4A42]">Update personal details, RSBSA, and other organizational affiliations</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="text-[#1B4332] hover:text-rose-600 text-lg font-bold p-1 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer"
                aria-label="Close"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveEditMember} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 text-left overscroll-contain scrollbar-thin scrollbar-thumb-slate-300">
                {/* Farmer Name & Member ID */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">First Name</label>
                      <input
                        type="text"
                        required
                        value={editFirstName}
                        onChange={(e) => setEditFirstName(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Middle Name</label>
                      <input
                        type="text"
                        value={editMiddleName}
                        onChange={(e) => setEditMiddleName(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Surname</label>
                      <input
                        type="text"
                        required
                        value={editSurname}
                        onChange={(e) => setEditSurname(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Member ID Code</label>
                    <input
                      type="text"
                      readOnly={!hasAssignedMemberId(editMemberIdNum)}
                      value={hasAssignedMemberId(editMemberIdNum) ? editMemberIdNum : PENDING_MEMBER_ID_LABEL}
                      onChange={(e) => {
                        if (hasAssignedMemberId(editMemberIdNum)) setEditMemberIdNum(e.target.value);
                      }}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-100 border border-[#D5CFC1] rounded-xl text-slate-900 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {/* Contact Number & Sitio Location */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Contact Number</label>
                    <input
                      type="text"
                      value={editContact}
                      onChange={(e) => setEditContact(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Sitio (Farm Location)</label>
                    <select
                      value={editSitio}
                      onChange={(e) => setEditSitio(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                    >
                      {SITIOS.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                </div>

                {/* Gender & Birth Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <div>
                      <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Gender</label>
                      <select
                        value={editGender}
                        onChange={(e) => {
                          const next = e.target.value as any;
                          setEditGender(next);
                          if (next !== 'Other') setEditCustomGender('');
                        }}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                      >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    {editGender === 'Other' && (
                      <div>
                        <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Specify Gender</label>
                        <input
                          type="text"
                          required
                          maxLength={20}
                          value={editCustomGender}
                          onChange={(e) => setEditCustomGender(e.target.value)}
                          placeholder="Specify gender..."
                          className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-[#D5CFC1] rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]"
                        />
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[#1B4332]">Birth Date (Optional)</label>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="text-xs font-semibold text-[#3A4A42]">Month
                        <input type="text" inputMode="numeric" maxLength={2} placeholder="MM" aria-label="Birth month" value={editBirthMonth} onChange={(e) => { setEditBirthMonth(e.target.value); setBirthDateError(''); }} className="mt-1 w-full min-w-0 px-3 py-3 text-base bg-white border border-[#D5CFC1] rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]" />
                      </label>
                      <label className="text-xs font-semibold text-[#3A4A42]">Day
                        <input type="text" inputMode="numeric" maxLength={2} placeholder="DD" aria-label="Birth day" value={editBirthDay} onChange={(e) => { setEditBirthDay(e.target.value); setBirthDateError(''); }} className="mt-1 w-full min-w-0 px-3 py-3 text-base bg-white border border-[#D5CFC1] rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]" />
                      </label>
                      <label className="text-xs font-semibold text-[#3A4A42]">Year
                        <input type="text" inputMode="numeric" maxLength={4} placeholder="YYYY" aria-label="Birth year" value={editBirthYear} onChange={(e) => { setEditBirthYear(e.target.value); setBirthDateError(''); }} className="mt-1 w-full min-w-0 px-3 py-3 text-base bg-white border border-[#D5CFC1] rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F] focus:ring-1 focus:ring-[#2D6A4F]" />
                      </label>
                    </div>
                    {birthDateError && <p role="alert" className="text-sm text-red-700">{birthDateError}</p>}
                  </div>
                </div>

                {/* Farmer IDs and Affiliations */}
                <div className="p-3 bg-[#EAF4EC] rounded-xl border border-[#D5CFC1] space-y-3">
                  <h4 className="text-xs font-bold text-[#1B4332] uppercase flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#2D6A4F]" />
                    <span>Farmer IDs & Affiliations</span>
                  </h4>
                  <div>
                    <label className="block text-[10px] font-bold text-[#1B4332] uppercase mb-1">RSBSA Registration</label>
                    <select
                      value={editIsRsbsa ? 'Registered' : 'Not Registered'}
                      onChange={(e) => setEditIsRsbsa(e.target.value === 'Registered')}
                      className="px-2 py-1.5 text-xs border border-[#D5CFC1] rounded-lg bg-white text-[#1B4332] font-semibold focus:outline-none focus:border-[#2D6A4F] cursor-pointer"
                    >
                      <option value="Not Registered">Not Registered</option>
                      <option value="Registered">Registered</option>
                    </select>
                  </div>
                  {editIsRsbsa && (
                    <input
                      type="text"
                      value={editRsbsa}
                      onChange={(e) => setEditRsbsa(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#D5CFC1] rounded-lg text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#2D6A4F]"
                    />
                  )}
                  <AffiliationManager
                    affiliations={editAffiliations}
                    onChange={setEditAffiliations}
                  />
                </div>

                {/* Crops & Livestock */}
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1.5 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-[#2D6A4F]" />
                    Primary Crops & Livestock Products
                  </label>
                  <div className="grid grid-cols-2 gap-2 bg-white p-2.5 rounded-xl border border-[#D5CFC1] max-h-28 overflow-y-auto">
                    {CROPS.map((crop) => (
                      <label key={crop} className="flex items-center gap-2 cursor-pointer text-[#1B4332] text-xs font-medium hover:text-[#2D6A4F]">
                        <input
                          type="checkbox"
                          checked={editSelectedCrops.includes(crop)}
                          onChange={() => handleEditCropToggle(crop)}
                          className="rounded border-slate-300 bg-white text-[#2D6A4F] focus:ring-0 focus:ring-offset-0"
                        />
                        <span className="truncate">{crop}</span>
                      </label>
                    ))}
                  </div>
                </div>

              </div>

              {/* Fixed Bottom Action Footer */}
              <div className="shrink-0 bg-[#F7F4EF] px-4 py-2.5 sm:px-5 border-t border-[#D5CFC1] flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="flex-1 py-2 text-xs sm:text-sm font-semibold bg-white border border-[#B8CDBE] hover:bg-[#F5F8F4] text-[#1B4332] rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 text-xs sm:text-sm font-semibold bg-[#2D6A4F] hover:bg-[#1B4332] text-white rounded-xl shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Update Farmer Record</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MEETING MINUTES MODAL */}
      {showMeetingModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in text-left">
          <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-5xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#EAF4EC] px-6 py-4 border-b border-[#D5CFC1] flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#1B4332] text-base">Log Assembly / Meeting Minutes</h3>
              </div>
              <button
                onClick={() => setShowMeetingModal(false)}
                className="text-[#4A5F57] hover:text-[#1B4332] text-xl font-bold p-1 rounded-lg hover:bg-white/60 transition-all cursor-pointer"
                aria-label="Close"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handleMeetingSubmit} className="p-6 space-y-4 overflow-y-auto">
              {/* Quick Link to Blank Attendance Printout */}
              <div className="bg-white p-3.5 rounded-2xl border border-[#D5CFC1] flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between shadow-xs">
                <div className="text-xs text-[#3A4A42]">
                  <span className="font-bold text-[#1B4332] block">Need a physical attendance sheet first?</span>
                  Generate, customize, and print blank sign-in sheets or complete active member checklists.
                </div>
                <button
                  type="button"
                  onClick={() => setShowAttendanceModal(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-[#EAF4EC] hover:bg-[#D8EAD9] text-[#1B4332] text-xs font-bold rounded-xl border border-[#B7D9BF] transition-all shrink-0 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[#1B4332]" />
                  <span>Download / Print Sheet</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Meeting Title</label>
                  <input
                    type="text"
                    required
                    value={meetingTitle}
                    onChange={(e) => setMeetingTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Date Held</label>
                  <input
                    type="date"
                    required
                    value={meetingDate}
                    onChange={(e) => setMeetingDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Location</label>
                  <input
                    type="text"
                    required
                    value={meetingLocation}
                    onChange={(e) => setMeetingLocation(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                  />
                </div>
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-xs font-bold text-[#1B4332] uppercase">Attendance Count</label>
                    <button
                      type="button"
                      onClick={() => setShowCreateRollCall(true)}
                      className="flex items-center gap-1 text-xs font-bold text-[#1B4332] hover:underline transition-all cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                      <span>{Object.keys(meetingAttendanceRecord).length > 0 ? 'Update Roll Call' : 'Take Digital Roll Call'}</span>
                    </button>
                  </div>

                  {Object.keys(meetingAttendanceRecord).length > 0 ? (
                    <div className="bg-white border border-emerald-300 p-2.5 rounded-xl flex items-center justify-between text-xs">
                      <div className="text-[#1B4332] flex items-center gap-1.5 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="truncate">
                          Roll call recorded:{' '}
                          <span className="font-extrabold text-emerald-800">
                            {Object.values(meetingAttendanceRecord).filter(v => v === 'Present').length} Present
                          </span>
                          {' '}({Object.values(meetingAttendanceRecord).filter(v => v === 'Absent').length} Absent,{' '}
                          {Object.values(meetingAttendanceRecord).filter(v => v === 'Excused').length} Excused)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMeetingAttendanceRecord({})}
                        className="text-[10px] font-bold text-rose-700 hover:text-rose-900 transition-all cursor-pointer underline shrink-0"
                      >
                        Reset
                      </button>
                    </div>
                  ) : (
                    <input
                      type="number"
                      min="1"
                      required
                      value={meetingAttendance}
                      onChange={(e) => setMeetingAttendance(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332] font-mono"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Meeting Agenda (Bulleted list)</label>
                <textarea
                  rows={3}
                  placeholder="1. Topic A&#10;2. Topic B&#10;3. Topic C"
                  value={meetingAgenda}
                  onChange={(e) => setMeetingAgenda(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Discussion Details & Minutes</label>
                <textarea
                  rows={5}
                  required
                  placeholder="Record summary of what was discussed, agreed items, next action items..."
                  value={meetingMinutes}
                  onChange={(e) => setMeetingMinutes(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowMeetingModal(false)}
                  className="flex-1 py-2.5 text-sm font-bold bg-white hover:bg-[#F0EDE7] text-[#4A5F57] rounded-xl border border-[#D5CFC1] transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 text-sm font-extrabold bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl shadow-md transition-all cursor-pointer"
                >
                  Save Meeting Log
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RESOLUTION MODAL */}
      {showResModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in text-left">
          <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-4xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#EAF4EC] px-6 py-4 border-b border-[#D5CFC1] flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#1B4332] text-base">Draft New Association Resolution</h3>
                <p className="text-xs text-[#4A5F57] font-medium">Official Association Resolution</p>
              </div>
              <button
                onClick={() => setShowResModal(false)}
                className="text-[#4A5F57] hover:text-[#1B4332] text-xl font-bold p-1 rounded-lg hover:bg-white/60 transition-all cursor-pointer"
                aria-label="Close"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handleResSubmit} className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-1">
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Resolution No.</label>
                  <input
                    type="text"
                    required
                    value={resNumber}
                    onChange={(e) => setResNumber(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332] font-mono font-bold"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Resolution Title</label>
                  <input
                    type="text"
                    required
                    value={resTitle}
                    onChange={(e) => setResTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Resolution Content / Description</label>
                <textarea
                  rows={4}
                  required
                  placeholder="Whereas, the members agree that..."
                  value={resDesc}
                  onChange={(e) => setResDesc(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Moved By (Proponent)</label>
                  <input
                    type="text"
                    value={resMovedBy}
                    onChange={(e) => setResMovedBy(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1">Seconded By (Supporter)</label>
                  <input
                    type="text"
                    value={resSecondedBy}
                    onChange={(e) => setResSecondedBy(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] placeholder-[#7A8F87] focus:outline-none focus:border-[#1B4332] focus:ring-1 focus:ring-[#1B4332]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1B4332] uppercase mb-1.5">Vote Tally (General Assembly)</label>
                <div className="grid grid-cols-3 gap-3 bg-white p-3.5 rounded-2xl border border-[#D5CFC1] text-center shadow-xs">
                  <div>
                    <label className="block text-[10px] text-emerald-800 font-extrabold uppercase mb-1">In Favor (Yes)</label>
                    <input
                      type="number"
                      min="0"
                      value={resInFavor}
                      onChange={(e) => setResInFavor(e.target.value)}
                      className="w-full text-center px-2 py-1.5 text-sm bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg text-[#1B4332] font-mono font-bold focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-rose-800 font-extrabold uppercase mb-1">Against (No)</label>
                    <input
                      type="number"
                      min="0"
                      value={resAgainst}
                      onChange={(e) => setResAgainst(e.target.value)}
                      className="w-full text-center px-2 py-1.5 text-sm bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg text-[#1B4332] font-mono font-bold focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#4A5F57] font-extrabold uppercase mb-1">Abstain</label>
                    <input
                      type="number"
                      min="0"
                      value={resAbstain}
                      onChange={(e) => setResAbstain(e.target.value)}
                      className="w-full text-center px-2 py-1.5 text-sm bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg text-[#1B4332] font-mono font-bold focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowResModal(false)}
                  className="flex-1 py-2.5 text-sm font-bold bg-white hover:bg-[#F0EDE7] text-[#4A5F57] rounded-xl border border-[#D5CFC1] transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 text-sm font-extrabold bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl shadow-md transition-all cursor-pointer"
                >
                  Save Draft Resolution
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRINT MINUTES MODAL */}
      <PrintMinutesModal
        meeting={selectedMeetingForPrint}
        onClose={() => setSelectedMeetingForPrint(null)}
        users={users}
      />

      {/* PRINT BLANK ATTENDANCE SHEET MODAL */}
      <PrintAttendanceModal
        isOpen={showAttendanceModal}
        onClose={() => setShowAttendanceModal(false)}
        members={activeMembers}
        users={activeUsers}
        membershipPayments={membershipPayments}
        membershipYear={membershipYear}
      />

      {/* DIGITAL ROLL CALL MODAL - NEW MEETING CREATION */}
      <RollCallModal
        isOpen={showCreateRollCall}
        onClose={() => setShowCreateRollCall(false)}
        meetingTitle={meetingTitle}
        members={activeMembers}
        initialRecord={meetingAttendanceRecord}
        onSave={setMeetingAttendanceRecord}
        membershipPayments={membershipPayments}
        membershipYear={membershipYear}
      />

      {/* DIGITAL ROLL CALL MODAL - EXISTING MEETING EDIT/UPDATE */}
      <RollCallModal
        isOpen={!!rollCallMeeting}
        onClose={() => setRollCallMeeting(null)}
        meetingTitle={rollCallMeeting?.title || ''}
        members={activeMembers}
        initialRecord={rollCallMeeting?.attendanceRecord}
        membershipPayments={membershipPayments}
        membershipYear={membershipYear}
        onSave={(newRecord) => {
          if (rollCallMeeting) {
            onUpdateMeeting({
              ...rollCallMeeting,
              attendanceRecord: newRecord,
              attendanceCount: Object.values(newRecord).filter(v => v === 'Present').length
            });
          }
        }}
      />

      {/* OFFICIAL PRINTABLE OFFICERS & MEMBER ROSTERS — segregated exportable,
          separate from the Secretary's other document exports. */}
      {showMemberLists && (
        <div className="fixed inset-0 z-[90] overflow-y-auto bg-slate-950/80 backdrop-blur-sm pt-[env(safe-area-inset-top)] print-modal-shell">
          <AFAMemberLists
            users={activeUsers}
            members={activeMembers}
            membershipPayments={membershipPayments}
            membershipYear={membershipYear}
            onClose={() => setShowMemberLists(false)}
          />
        </div>
      )}

      {/* SECRETARY OFFICIAL TEMPLATES MODAL (LOI, RESOLUTION, REQUEST LETTER) */}
      <SecretaryTemplatesModal
        isOpen={showTemplatesModal}
        onClose={() => setShowTemplatesModal(false)}
        members={activeMembers}
        resolutions={activeResolutions}
        onAddResolution={onAddResolution}
        users={activeUsers}
      />

      {/* MEMBER REGISTRATION & ID BADGE MODAL */}
      <MemberIdBadgeModal
        isOpen={!!selectedMemberForBadge}
        onClose={() => setSelectedMemberForBadge(null)}
        member={selectedMemberForBadge}
        allMembers={members}
        users={users}
        membershipYear={membershipYear}
      />

      {/* CREDENTIAL HANDOUT SLIP MODAL (Issued after member enrollment) */}
      {createdCredentials && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in text-left">
          <div className="bg-[#F7F4EF] border-2 border-[#1B4332] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden p-6 text-left space-y-4">
            <div className="flex items-center gap-3 border-b border-[#D5CFC1] pb-3.5">
              <div className="w-11 h-11 rounded-2xl bg-[#EAF4EC] border border-[#B7D9BF] flex items-center justify-center text-[#1B4332] shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-[#1B4332] text-base">Farmer Enrolled & Login Created!</h3>
                <p className="text-xs text-[#4A5F57] font-medium">Official Portal Credentials issued by Secretary</p>
              </div>
            </div>

            <div className="bg-white border border-[#D5CFC1] rounded-2xl p-4 space-y-2.5 shadow-xs">
              <div className="flex justify-between items-center text-xs">
                <span className="text-[#4A5F57] font-bold uppercase">Farmer Name:</span>
                <span className="text-[#1B4332] font-extrabold text-sm">{createdCredentials.name}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-[#4A5F57] font-bold uppercase">Member ID:</span>
                <span className="text-[#1B4332] font-mono font-bold bg-[#FAF8F5] px-2 py-0.5 rounded border border-[#D5CFC1]">{createdCredentials.memberId}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-[#4A5F57] font-bold uppercase">Sitio:</span>
                <span className="text-[#3A4A42] font-medium">{createdCredentials.sitio}</span>
              </div>

              <div className="border-t border-[#EAE6DF] pt-2.5 flex justify-between items-center text-xs">
                <span className="text-[#4A5F57] font-bold uppercase flex items-center gap-1">
                  <Key className="w-3.5 h-3.5 text-amber-700" />
                  <span>Portal Username:</span>
                </span>
                <code className="bg-[#FAF8F5] px-2.5 py-1 rounded-lg text-[#1B4332] font-mono font-extrabold text-xs border border-[#D5CFC1]">
                  {createdCredentials.username}
                </code>
              </div>

              <div className="flex justify-between items-center text-xs">
                <span className="text-[#4A5F57] font-bold uppercase flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-[#1B4332]" />
                  <span>Initial Password:</span>
                </span>
                <code className="bg-[#EAF4EC] px-2.5 py-1 rounded-lg text-[#1B4332] font-mono font-extrabold text-xs border border-[#B7D9BF]">
                  {createdCredentials.initialPassword}
                </code>
              </div>
            </div>

            <div className="text-xs text-[#1B4332] leading-relaxed bg-[#EAF4EC] p-3 rounded-xl border border-[#B7D9BF] flex items-start gap-2">
              <Info className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
              <span>
                Give this Username and Password to <strong>{createdCredentials.name}</strong> so they can sign in to their personal Member Portal.
              </span>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(
                    `AFA FARMER PORTAL LOGIN\nMember: ${createdCredentials.name}\nMember ID: ${createdCredentials.memberId}\nUsername: ${createdCredentials.username}\nPassword: ${createdCredentials.initialPassword}\nPortal: Alegria Farmers Association`
                  );
                  setCopiedCredentials(true);
                  setTimeout(() => setCopiedCredentials(false), 2500);
                }}
                className="flex-1 py-2.5 bg-white hover:bg-[#F0EDE7] text-[#1B4332] border border-[#D5CFC1] rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
              >
                {copiedCredentials ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCredentials ? 'Credentials Copied!' : 'Copy Credentials'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCreatedCredentials(null)}
                className="flex-1 py-2.5 bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl text-xs font-black transition-all cursor-pointer text-center shadow-md"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANAGE / RESET PORTAL CREDENTIALS MODAL */}
      {loginManageMember && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in text-left">
          <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden p-6 text-left space-y-4">
            <div className="flex justify-between items-center border-b border-[#D5CFC1] pb-3.5">
              <div>
                <h3 className="font-extrabold text-[#1B4332] text-base flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#1B4332]" />
                  <span>Manage Portal Credentials</span>
                </h3>
                <p className="text-xs text-[#4A5F57] mt-0.5">Farmer: <strong className="text-[#1B4332]">{loginManageMember.name}</strong> ({loginManageMember.memberIdNumber})</p>
              </div>
              <button
                onClick={() => setLoginManageMember(null)}
                className="text-[#4A5F57] hover:text-[#1B4332] text-xl font-bold p-1 cursor-pointer rounded-lg hover:bg-white/60 transition-all"
                aria-label="Close"
              >
                &times;
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!manageUsername.trim() || !managePassword.trim()) return;
                const error = validatePasswordPolicy(managePassword, manageUsername, 'Member', users.find((user) => user.id === loginManageMember.id)?.passwordHistory || []);
                if (error) {
                  setManagePasswordError(error);
                  return;
                }
                setManagePasswordError('');
                if (onManageMemberLogin) {
                  const saved = await onManageMemberLogin(loginManageMember.id, manageUsername.trim(), managePassword.trim());
                  if (saved === false) return;
                }
                setLoginManageMember(null);
              }}
              className="space-y-4"
            >
              <div className="space-y-1">
                <label className="block text-xs font-bold text-[#1B4332] uppercase">Portal Username</label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-[#4A5F57] font-mono">@</span>
                  <input
                    type="text"
                    required
                    value={manageUsername}
                    onChange={(e) => setManageUsername(e.target.value)}
                    className="w-full pl-7 pr-3 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] font-mono focus:outline-none focus:border-[#1B4332]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="block text-xs font-bold text-[#1B4332] uppercase">Password</label>
                  <button
                    type="button"
                    onClick={() => setManagePassword(generateInitialPassword(manageUsername, 'Member'))}
                    className="text-xs text-[#1B4332] hover:underline font-bold cursor-pointer"
                  >
                    Generate Random
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showManagePassword ? "text" : "password"}
                    required
                    value={managePassword}
                    onChange={(e) => { setManagePassword(e.target.value); setManagePasswordError(''); }}
                    className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] font-mono pr-10 focus:outline-none focus:border-[#1B4332]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowManagePassword(!showManagePassword)}
                    className="absolute right-3 top-2.5 text-[#4A5F57] hover:text-[#1B4332] cursor-pointer"
                  >
                    {showManagePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="text-xs text-[#4A5F57] bg-white p-3 rounded-xl border border-[#D5CFC1]">
                Saving this will immediately create or update this member&apos;s portal account credentials.
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setLoginManageMember(null)}
                  className="flex-1 py-2.5 bg-white hover:bg-[#F0EDE7] text-[#4A5F57] rounded-xl text-xs font-bold border border-[#D5CFC1] transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl text-xs font-black transition-all shadow-md cursor-pointer"
                >
                  Save Credentials
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STAGE 1: ARCHIVE MODALS (Members, Meetings, Resolutions) */}
      <ArchiveRecordModal
        isOpen={Boolean(memberToArchive)}
        entityLabel="Member"
        recordTitle={memberToArchive?.name || ''}
        recordSubtitle={memberToArchive ? `ID: ${memberToArchive.memberIdNumber || PENDING_MEMBER_ID_LABEL} • ${memberToArchive.farmLocation}` : undefined}
        impactNote="Archiving hides this farmer from active lists and pauses any linked Member portal login. All historical membership payment receipts and DOLE snapshots remain preserved."
        onClose={() => setMemberToArchive(null)}
        onConfirm={(reason) => {
          if (memberToArchive) onToggleArchiveMember?.(memberToArchive.id, true, reason);
          setMemberToArchive(null);
        }}
      />

      <ArchiveRecordModal
        isOpen={Boolean(meetingToArchive)}
        entityLabel="Meeting"
        recordTitle={meetingToArchive?.title || ''}
        recordSubtitle={meetingToArchive ? `${meetingToArchive.date} • ${meetingToArchive.location}` : undefined}
        onClose={() => setMeetingToArchive(null)}
        onConfirm={(reason) => {
          if (meetingToArchive) onToggleArchiveMeeting?.(meetingToArchive.id, true, reason);
          setMeetingToArchive(null);
        }}
      />

      <ArchiveRecordModal
        isOpen={Boolean(resolutionToArchive)}
        entityLabel="Resolution"
        recordTitle={resolutionToArchive ? `${resolutionToArchive.resolutionNumber}: ${resolutionToArchive.title}` : ''}
        recordSubtitle={resolutionToArchive ? `Status: ${resolutionToArchive.status} • Date: ${resolutionToArchive.dateAgreed}` : undefined}
        onClose={() => setResolutionToArchive(null)}
        onConfirm={(reason) => {
          if (resolutionToArchive) onToggleArchiveResolution?.(resolutionToArchive.id, true, reason);
          setResolutionToArchive(null);
        }}
      />

      {/* STAGE 2: PERMANENT DELETE MODALS (President Only, Archived Records Only) */}
      <PermanentDeleteModal
        isOpen={Boolean(memberToDelete)}
        entityLabel="Member"
        recordTitle={memberToDelete?.name || ''}
        recordSubtitle={memberToDelete ? `ID: ${memberToDelete.memberIdNumber || PENDING_MEMBER_ID_LABEL} • ${memberToDelete.farmLocation}` : undefined}
        archivedDate={memberToDelete?.archivedDate}
        archivedBy={memberToDelete?.archivedBy}
        archiveReason={memberToDelete?.archiveReason}
        cascadeWarning="Permanently deleting this archived member will also erase any linked plain Member login account and their membership payment rows from PostgreSQL."
        onClose={() => setMemberToDelete(null)}
        onConfirm={(reason) => {
          if (memberToDelete) onDeleteMember?.(memberToDelete.id, reason);
          setMemberToDelete(null);
        }}
      />

      <PermanentDeleteModal
        isOpen={Boolean(meetingToDelete)}
        entityLabel="Meeting"
        recordTitle={meetingToDelete?.title || ''}
        recordSubtitle={meetingToDelete ? `${meetingToDelete.date} • ${meetingToDelete.location}` : undefined}
        archivedDate={meetingToDelete?.archivedDate}
        archivedBy={meetingToDelete?.archivedBy}
        archiveReason={meetingToDelete?.archiveReason}
        onClose={() => setMeetingToDelete(null)}
        onConfirm={(reason) => {
          if (meetingToDelete) onDeleteMeeting?.(meetingToDelete.id, reason);
          setMeetingToDelete(null);
        }}
      />

      <PermanentDeleteModal
        isOpen={Boolean(resolutionToDelete)}
        entityLabel="Resolution"
        recordTitle={resolutionToDelete ? `${resolutionToDelete.resolutionNumber}: ${resolutionToDelete.title}` : ''}
        archivedDate={resolutionToDelete?.archivedDate}
        archivedBy={resolutionToDelete?.archivedBy}
        archiveReason={resolutionToDelete?.archiveReason}
        onClose={() => setResolutionToDelete(null)}
        onConfirm={(reason) => {
          if (resolutionToDelete) onDeleteResolution?.(resolutionToDelete.id, reason);
          setResolutionToDelete(null);
        }}
      />
    </div>
  );
}








