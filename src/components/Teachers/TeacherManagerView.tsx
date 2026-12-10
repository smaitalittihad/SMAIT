import { useState, useMemo, useEffect } from 'react';
import {
  ExamSubject,
  LetterheadConfig,
  Teacher,
  TeacherAccountRecord,
  TeacherEditableField,
  TeacherPortalConfig,
} from '../../types';
import { hashPassword } from '../../services/crypto';
import { ExportService } from '../../services/exportService';
import { PRESENCE_STALE_MS } from '../../utils/presence';
import {
  DEFAULT_TEACHER_GURU_MENUS,
  DEFAULT_TEACHER_PORTAL_MENUS,
  GURU_MENU_OPTIONS,
  TOGGLEABLE_ADMIN_MENUS,
} from '../../utils/permissions';
import { TeacherFormModal } from './TeacherFormModal';
import { TeacherBulkImportModal } from './TeacherBulkImportModal';
import { TeacherCardModal } from './TeacherCardModal';
import { hasUploadedPhoto } from '../../utils/imageUtils';
import {
  Briefcase,
  Search,
  Plus,
  Upload,
  Download,
  Edit3,
  Trash2,
  QrCode,
  CheckSquare,
  Square,
  ShieldCheck,
  Clock,
  CheckCircle,
  XCircle,
  Key,
  RotateCcw,
  SlidersHorizontal,
  BookOpen,
  Radio,
  Users,
  X,
  UserCheck,
  Loader2,
} from 'lucide-react';

interface TeacherManagerViewProps {
  teachers: Teacher[];
  teacherAccounts: Record<string, TeacherAccountRecord>;
  portalConfig: TeacherPortalConfig;
  availableClasses: string[];
  examSubjects?: ExamSubject[];
  letterhead?: LetterheadConfig;
  isSuperAdmin: boolean;
  onAddTeacher: (data: Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>) => Promise<void> | void;
  onUpdateTeacher: (id: string, data: Partial<Teacher>) => Promise<void> | void;
  onBulkUpdateTeachers: (ids: string[], updates: Partial<Teacher>, subjectMode?: 'add' | 'replace') => Promise<void>;
  onDeleteTeacher: (id: string) => Promise<void> | void;
  onDeleteTeachersBulk: (ids: string[]) => Promise<void>;
  onBulkImportTeachers: (
    data: Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>[],
    fileName?: string
  ) => Promise<void>;
  onSaveTeacherAccount: (account: TeacherAccountRecord) => Promise<void>;
  onSaveTeacherPortalConfig: (config: TeacherPortalConfig) => Promise<void>;
}

const TEACHER_EDITABLE_FIELD_OPTIONS: {
  key: TeacherEditableField;
  label: string;
  desc: string;
}[] = [
  { key: 'name', label: 'Nama Lengkap', desc: 'Izinkan guru memperbarui nama tampilan' },
  { key: 'nip', label: 'NIP / NIY', desc: 'Izinkan guru memperbarui nomor NIP/NIY' },
  { key: 'gender', label: 'Jenis Kelamin', desc: 'Izinkan ubah L / P' },
  { key: 'subjects', label: 'Mata Pelajaran', desc: 'Izinkan guru mengubah daftar mapel ampu' },
  { key: 'position', label: 'Jabatan / Tugas', desc: 'Izinkan ubah jabatan sekolah' },
  { key: 'phone', label: 'No. HP / WhatsApp', desc: 'Izinkan perbarui nomor telepon aktif' },
  { key: 'email', label: 'Email', desc: 'Izinkan perbarui alamat email' },
  { key: 'address', label: 'Alamat Rumah', desc: 'Izinkan perbarui alamat rumah' },
  { key: 'photoUrl', label: 'Upload Foto Profil', desc: 'Izinkan guru mengunggah atau mengubah foto profil sendiri' },
];

export function isTeacherAccountOnline(
  account: TeacherAccountRecord | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!account) return false;
  const sessionList = Object.values(account.activeSessions || {});
  if (sessionList.length > 0) {
    return sessionList.some((s) => {
      if (!s || !s.isActive) return false;
      if (!s.lastSeenAt) return true;
      const parsed = Date.parse(s.lastSeenAt);
      return Number.isNaN(parsed) ? true : nowMs - parsed <= PRESENCE_STALE_MS;
    });
  }
  if (account.isOnline !== true) return false;
  if (!account.lastSeenAt) return true;
  const parsed = Date.parse(account.lastSeenAt);
  return Number.isNaN(parsed) ? true : nowMs - parsed <= PRESENCE_STALE_MS;
}

export function TeacherManagerView({
  teachers,
  teacherAccounts,
  portalConfig,
  availableClasses,
  examSubjects = [],
  letterhead,
  isSuperAdmin,
  onAddTeacher,
  onUpdateTeacher,
  onBulkUpdateTeachers,
  onDeleteTeacher,
  onDeleteTeachersBulk,
  onBulkImportTeachers,
  onSaveTeacherAccount,
  onSaveTeacherPortalConfig,
}: TeacherManagerViewProps) {
  const [subTab, setSubTab] = useState<'master' | 'portal'>('master');
  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [genderFilter, setGenderFilter] = useState<'all' | 'L' | 'P'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'aktif' | 'nonaktif' | 'pindah' | 'pensiun'>('all');
  const [adminFilter, setAdminFilter] = useState<'all' | 'approved' | 'pending' | 'non_admin'>('all');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<Teacher | null>(null);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [cardTeacher, setCardTeacher] = useState<Teacher | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Bulk Edit Modal
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [bulkSubjectsInput, setBulkSubjectsInput] = useState('');
  const [bulkSubjectsMode, setBulkSubjectsMode] = useState<'add' | 'replace'>('add');
  const [bulkClassId, setBulkClassId] = useState('__keep__');
  const [bulkGender, setBulkGender] = useState<'__keep__' | 'L' | 'P'>('__keep__');
  const [bulkPosition, setBulkPosition] = useState('');
  const [bulkStatus, setBulkStatus] = useState<'__keep__' | 'aktif' | 'nonaktif' | 'pindah' | 'pensiun'>('__keep__');
  const [bulkAdminState, setBulkAdminState] = useState<'__keep__' | 'approved' | 'none'>('__keep__');

  // Delete confirmation modal
  const [confirmDelete, setConfirmDelete] = useState<{
    mode: 'single' | 'bulk';
    teacher?: Teacher;
    ids: string[];
  } | null>(null);

  // Portal / Account states
  const [portalSearch, setPortalSearch] = useState('');
  const [editingPwTeacherId, setEditingPwTeacherId] = useState<string | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [editingMenuTeacherId, setEditingMenuTeacherId] = useState<string | null>(null);
  const [editingSubjectsTeacher, setEditingSubjectsTeacher] = useState<Teacher | null>(null);
  const [subjectModalTags, setSubjectModalTags] = useState<string[]>([]);
  const [subjectModalInput, setSubjectModalInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 4000);
  };

  const allSubjectOptions = useMemo(() => {
    const set = new Set<string>();
    teachers.forEach((t) => (t.subjects || []).forEach((s) => s.trim() && set.add(s.trim())));
    examSubjects.forEach((es) => es.name?.trim() && set.add(es.name.trim()));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [teachers, examSubjects]);

  const stats = useMemo(() => {
    const total = teachers.length;
    const aktif = teachers.filter((t) => t.status === 'aktif').length;
    const approvedAdmins = teachers.filter(
      (t) =>
        t.isAdmin &&
        t.adminApprovalStatus !== 'pending' &&
        t.adminApprovalStatus !== 'rejected'
    ).length;
    const pendingAdmins = teachers.filter((t) => t.adminApprovalStatus === 'pending').length;
    const ikhwan = teachers.filter((t) => t.gender === 'L').length;
    const akhwat = teachers.filter((t) => t.gender === 'P').length;
    const onlineCount = teachers.filter((t) =>
      isTeacherAccountOnline(teacherAccounts[t.id], nowMs)
    ).length;
    return { total, aktif, approvedAdmins, pendingAdmins, ikhwan, akhwat, onlineCount };
  }, [teachers, teacherAccounts, nowMs]);

  const filteredTeachers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teachers
      .filter((t) => {
        if (subjectFilter !== 'all') {
          const hasSub = (t.subjects || []).some(
            (s) => s.trim().toLowerCase() === subjectFilter.toLowerCase()
          );
          if (!hasSub) return false;
        }
        if (genderFilter !== 'all' && t.gender !== genderFilter) return false;
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (adminFilter === 'approved') {
          const ok =
            t.isAdmin === true &&
            t.adminApprovalStatus !== 'pending' &&
            t.adminApprovalStatus !== 'rejected';
          if (!ok) return false;
        } else if (adminFilter === 'pending') {
          if (t.adminApprovalStatus !== 'pending') return false;
        } else if (adminFilter === 'non_admin') {
          if (t.isAdmin || t.adminApprovalStatus === 'pending') return false;
        }
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          t.badgeNumber.toLowerCase().includes(q) ||
          (t.nip || '').toLowerCase().includes(q) ||
          (t.position || '').toLowerCase().includes(q) ||
          (t.subjects || []).some((s) => s.toLowerCase().includes(q)) ||
          (t.assignedClassId || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [teachers, searchQuery, subjectFilter, genderFilter, statusFilter, adminFilter]);

  const selectedTeachers = useMemo(
    () => teachers.filter((t) => selectedIds.has(t.id)),
    [teachers, selectedIds]
  );

  const allFilteredSelected =
    filteredTeachers.length > 0 && filteredTeachers.every((t) => selectedIds.has(t.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredTeachers.forEach((t) => next.delete(t.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredTeachers.forEach((t) => next.add(t.id));
        return next;
      });
    }
  };

  const handleBulkCardsPdf = async () => {
    const targets = selectedTeachers.length > 0 ? selectedTeachers : filteredTeachers;
    if (targets.length === 0) return;
    setIsExportingPdf(true);
    try {
      await ExportService.exportTeacherCardsPdf(
        targets,
        letterhead,
        `Kartu_Badge_Guru_${targets.length}.pdf`
      );
      showFeedback(`Berhasil mencetak ${targets.length} kartu No Badge Guru ke PDF.`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleApplyBulkEdit = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const updates: Partial<Teacher> = {};

    const parsedSubjects = bulkSubjectsInput
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsedSubjects.length > 0) {
      updates.subjects = parsedSubjects;
    }
    if (bulkClassId !== '__keep__') {
      updates.assignedClassId = bulkClassId || undefined;
    }
    if (bulkGender !== '__keep__') {
      updates.gender = bulkGender;
    }
    if (bulkPosition.trim()) {
      updates.position = bulkPosition.trim();
    }
    if (bulkStatus !== '__keep__') {
      updates.status = bulkStatus;
    }
    if (bulkAdminState === 'approved') {
      updates.isAdmin = true;
      updates.adminApprovalStatus = 'approved';
    } else if (bulkAdminState === 'none') {
      updates.isAdmin = false;
      updates.adminApprovalStatus = 'none';
    }

    setIsSaving(true);
    try {
      await onBulkUpdateTeachers(ids, updates, bulkSubjectsMode);
      setIsBulkEditOpen(false);
      setBulkSubjectsInput('');
      setBulkPosition('');
      setBulkClassId('__keep__');
      setBulkGender('__keep__');
      setBulkStatus('__keep__');
      setBulkAdminState('__keep__');
      showFeedback(`${ids.length} data guru berhasil diperbarui secara massal.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleApproveTeacherAdmin = async (t: Teacher, approve: boolean) => {
    setIsSaving(true);
    try {
      await onUpdateTeacher(t.id, {
        isAdmin: approve,
        adminApprovalStatus: approve ? 'approved' : 'rejected',
      });
      showFeedback(
        approve
          ? `${t.name} (No Badge ${t.badgeNumber}) berhasil di-ACC menjadi Admin & tetap memiliki Menu Guru.`
          : `Status admin untuk ${t.name} ditolak / dicabut.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleEditableField = async (field: TeacherEditableField) => {
    if (!isSuperAdmin) return;
    const current = portalConfig.editableFields || [];
    const next = current.includes(field)
      ? current.filter((f) => f !== field)
      : [...current, field];
    await onSaveTeacherPortalConfig({
      ...portalConfig,
      editableFields: next,
    });
    showFeedback('Pengaturan kolom biodata guru berhasil disimpan.');
  };

  const globalAllowedMenus = portalConfig.allowedTeacherMenus ?? DEFAULT_TEACHER_PORTAL_MENUS;

  const handleToggleGlobalMenu = async (menuId: string) => {
    if (!isSuperAdmin) return;
    const next = globalAllowedMenus.includes(menuId)
      ? globalAllowedMenus.filter((m) => m !== menuId)
      : [...globalAllowedMenus, menuId];
    await onSaveTeacherPortalConfig({
      ...portalConfig,
      allowedTeacherMenus: next,
    });
    showFeedback('Hak akses menu default guru diperbarui.');
  };

  const handleApplyGlobalPreset = async (menus: string[], label: string) => {
    if (!isSuperAdmin) return;
    await onSaveTeacherPortalConfig({
      ...portalConfig,
      allowedTeacherMenus: menus,
    });
    showFeedback(`Preset menu "${label}" diterapkan.`);
  };

  const handleSaveTeacherPassword = async (t: Teacher) => {
    if (!newPasswordInput.trim() || newPasswordInput.trim().length < 4) return;
    setIsSaving(true);
    try {
      const existing = teacherAccounts[t.id] || {
        id: t.id,
        teacherId: t.id,
        isCustomPassword: false,
      };
      const passwordHash = await hashPassword(newPasswordInput.trim());
      await onSaveTeacherAccount({
        ...existing,
        id: t.id,
        teacherId: t.id,
        isCustomPassword: true,
        passwordHash,
        updatedAt: new Date().toISOString(),
      });
      setEditingPwTeacherId(null);
      setNewPasswordInput('');
      showFeedback(`Kata sandi akun guru ${t.name} (${t.badgeNumber}) berhasil diperbarui.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetTeacherPassword = async (t: Teacher) => {
    setIsSaving(true);
    try {
      const existing = teacherAccounts[t.id] || {
        id: t.id,
        teacherId: t.id,
        isCustomPassword: false,
      };
      await onSaveTeacherAccount({
        ...existing,
        id: t.id,
        teacherId: t.id,
        isCustomPassword: false,
        passwordHash: undefined,
        updatedAt: new Date().toISOString(),
      });
      showFeedback(`Kata sandi ${t.name} dikembalikan ke default No Badge (${t.badgeNumber}).`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleTeacherSpecificMenu = async (t: Teacher, menuId: string) => {
    const existing = teacherAccounts[t.id] || {
      id: t.id,
      teacherId: t.id,
      isCustomPassword: false,
    };
    const baseMenus = existing.allowedMenus ?? globalAllowedMenus;
    const nextMenus = baseMenus.includes(menuId)
      ? baseMenus.filter((m) => m !== menuId)
      : [...baseMenus, menuId];

    await onSaveTeacherAccount({
      ...existing,
      id: t.id,
      teacherId: t.id,
      allowedMenus: nextMenus,
      updatedAt: new Date().toISOString(),
    });
    showFeedback(`Menu khusus untuk ${t.name} diperbarui.`);
  };

  const handleResetTeacherSpecificMenus = async (t: Teacher) => {
    const existing = teacherAccounts[t.id];
    if (!existing) return;
    await onSaveTeacherAccount({
      ...existing,
      allowedMenus: undefined,
      updatedAt: new Date().toISOString(),
    });
    showFeedback(`Akses menu ${t.name} mengikuti aturan global.`);
  };

  const openSubjectsModal = (t: Teacher) => {
    setEditingSubjectsTeacher(t);
    setSubjectModalTags([...(t.subjects || [])]);
    setSubjectModalInput('');
  };

  const addModalSubjectTag = (raw: string) => {
    const parts = raw
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setSubjectModalTags((prev) => {
      const existing = new Set(prev.map((p) => p.toLowerCase()));
      return [...prev, ...parts.filter((p) => !existing.has(p.toLowerCase()))];
    });
    setSubjectModalInput('');
  };

  const handleSaveTeacherSubjects = async () => {
    if (!editingSubjectsTeacher) return;
    setIsSaving(true);
    try {
      await onUpdateTeacher(editingSubjectsTeacher.id, {
        subjects: subjectModalTags,
      });
      showFeedback(
        `Mata pelajaran pilihan admin untuk ${editingSubjectsTeacher.name} berhasil disimpan (${subjectModalTags.length} mapel).`
      );
      setEditingSubjectsTeacher(null);
    } finally {
      setIsSaving(false);
    }
  };

  const pendingTeachers = useMemo(
    () => teachers.filter((t) => t.adminApprovalStatus === 'pending'),
    [teachers]
  );

  const portalTeachers = useMemo(() => {
    const q = portalSearch.trim().toLowerCase();
    return teachers
      .filter((t) => {
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          t.badgeNumber.toLowerCase().includes(q) ||
          (t.subjects || []).some((s) => s.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const aOn = isTeacherAccountOnline(teacherAccounts[a.id], nowMs) ? 1 : 0;
        const bOn = isTeacherAccountOnline(teacherAccounts[b.id], nowMs) ? 1 : 0;
        if (aOn !== bOn) return bOn - aOn;
        return a.name.localeCompare(b.name);
      });
  }, [teachers, portalSearch, teacherAccounts, nowMs]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
            Manajemen Master Guru &amp; Portal No Badge
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-emerald-700" />
            <span>Kelola Guru, Mata Pelajaran &amp; Akses Admin</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Guru login menggunakan <b>No Badge</b> (kata sandi awal = No Badge). Guru dapat di-ACC menjadi Admin pada akun yang sama dengan pemisahan Menu Guru &amp; Menu Admin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setSubTab('master')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition ${
                subTab === 'master'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Data Master Guru ({teachers.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('portal')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition inline-flex items-center gap-1.5 ${
                subTab === 'portal'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Akun No Badge, Mapel &amp; ACC Admin</span>
              {stats.pendingAdmins > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-400 text-slate-950">
                  {stats.pendingAdmins}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Total Guru</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{stats.total}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{stats.aktif} Aktif Mengajar</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold text-emerald-700 uppercase">Guru + Admin (ACC)</p>
          <p className="text-2xl font-black text-emerald-800 mt-1">{stats.approvedAdmins}</p>
          <p className="text-[11px] text-emerald-600 mt-0.5">1 Akun · Menu Terpisah</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-xs">
          <p className="text-[11px] font-bold text-amber-700 uppercase">Ajuan Admin</p>
          <p className="text-2xl font-black text-amber-800 mt-1">{stats.pendingAdmins}</p>
          <p className="text-[11px] text-amber-700 mt-0.5">Menunggu ACC Super Admin</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold text-sky-700 uppercase">Online Saat Ini</p>
          <p className="text-2xl font-black text-sky-800 mt-1">{stats.onlineCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Via Login No Badge</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs col-span-2 lg:col-span-1">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Komposisi L / P</p>
          <p className="text-2xl font-black text-slate-900 mt-1">
            {stats.ikhwan} <span className="text-sm font-bold text-slate-400">/</span> {stats.akhwat}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Ustadz / Ustadzah</p>
        </div>
      </div>

      {subTab === 'master' ? (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama, No Badge, NIP, mapel..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                  />
                </div>

                <select
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  <option value="all">Semua Mapel Diampu</option>
                  {allSubjectOptions.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>

                <select
                  value={genderFilter}
                  onChange={(e) => setGenderFilter(e.target.value as 'all' | 'L' | 'P')}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  <option value="all">Semua Gender (L/P)</option>
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(
                      e.target.value as 'all' | 'aktif' | 'nonaktif' | 'pindah' | 'pensiun'
                    )
                  }
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  <option value="all">Semua Status</option>
                  <option value="aktif">Aktif</option>
                  <option value="nonaktif">Nonaktif</option>
                  <option value="pindah">Pindah</option>
                  <option value="pensiun">Pensiun</option>
                </select>

                <select
                  value={adminFilter}
                  onChange={(e) =>
                    setAdminFilter(
                      e.target.value as 'all' | 'approved' | 'pending' | 'non_admin'
                    )
                  }
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  <option value="all">Semua Status Admin</option>
                  <option value="approved">Admin Disetujui (ACC)</option>
                  <option value="pending">Menunggu ACC Admin</option>
                  <option value="non_admin">Guru Biasa</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => ExportService.exportTeachersToExcel(filteredTeachers)}
                  disabled={filteredTeachers.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleBulkCardsPdf}
                  disabled={filteredTeachers.length === 0 || isExportingPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  {isExportingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                  ) : (
                    <QrCode className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  <span>
                    Cetak Kartu PDF ({selectedTeachers.length > 0 ? selectedTeachers.length : filteredTeachers.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsBulkImportOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Excel</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingTeacher(null);
                    setIsFormOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Guru</span>
                </button>
              </div>
            </div>

            {selectedIds.size > 0 && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-950">
                  {selectedIds.size} guru terpilih
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsBulkEditOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-lg text-xs font-bold cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Massal (Mapel / ACC / Kelas / Status)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({
                        mode: 'bulk',
                        ids: Array.from(selectedIds),
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Terpilih ({selectedIds.size})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 font-semibold cursor-pointer"
                  >
                    Batal Pilih
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Master Teacher Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                  <tr>
                    <th className="py-3 px-3 w-10 text-center">
                      <button
                        type="button"
                        onClick={toggleSelectAllFiltered}
                        className="text-slate-600 hover:text-emerald-700 cursor-pointer"
                        title="Pilih semua guru yang tampil"
                      >
                        {allFilteredSelected ? (
                          <CheckSquare className="w-4 h-4 text-emerald-700" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="py-3 px-3">No Badge &amp; NIP</th>
                    <th className="py-3 px-3 min-w-[200px]">Nama Guru &amp; Kontak</th>
                    <th className="py-3 px-3 text-center">L/P</th>
                    <th className="py-3 px-3 min-w-[220px]">Mata Pelajaran yang Diampu</th>
                    <th className="py-3 px-3">Jabatan &amp; Kelas</th>
                    <th className="py-3 px-3 text-center">Status &amp; Admin</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTeachers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        Belum ada data guru yang sesuai filter. Klik &quot;Tambah Guru&quot; atau &quot;Import Excel&quot;.
                      </td>
                    </tr>
                  ) : (
                    filteredTeachers.map((t) => {
                      const isSelected = selectedIds.has(t.id);
                      const acc = teacherAccounts[t.id];
                      const isOnline = isTeacherAccountOnline(acc, nowMs);
                      const isApprovedAdmin =
                        t.isAdmin === true &&
                        t.adminApprovalStatus !== 'pending' &&
                        t.adminApprovalStatus !== 'rejected';
                      const isPendingAdmin = t.adminApprovalStatus === 'pending';

                      return (
                        <tr
                          key={t.id}
                          className={isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}
                        >
                          <td className="py-3 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => toggleSelect(t.id)}
                              className="text-slate-500 hover:text-emerald-700 cursor-pointer"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-emerald-700" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>

                          <td className="py-3 px-3">
                            <p className="font-mono font-extrabold text-emerald-800">
                              {t.badgeNumber}
                            </p>
                            {t.nip && (
                              <p className="text-[10px] font-mono text-slate-500">
                                NIP: {t.nip}
                              </p>
                            )}
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2.5">
                              <div
                                className={`w-9 h-9 rounded-xl overflow-hidden shrink-0 ${
                                  hasUploadedPhoto(t.photoUrl)
                                    ? 'border border-slate-200 bg-white'
                                    : 'border border-dashed border-slate-300 bg-slate-50'
                                }`}
                              >
                                {hasUploadedPhoto(t.photoUrl) ? (
                                  <img
                                    src={t.photoUrl}
                                    alt={t.name}
                                    className="w-full h-full object-cover"
                                  />
                                ) : null}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                      isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                                    }`}
                                    title={isOnline ? 'Sedang Online' : 'Offline'}
                                  />
                                  <p className="font-bold text-slate-900">{t.name}</p>
                                </div>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {t.phone || '-'}
                                  {t.email ? ` · ${t.email}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                t.gender === 'P'
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-sky-100 text-sky-700'
                              }`}
                            >
                              {t.gender}
                            </span>
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              {(t.subjects || []).length > 0 ? (
                                t.subjects!.map((sub) => (
                                  <span
                                    key={sub}
                                    className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold"
                                  >
                                    {sub}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[11px] italic text-amber-700">
                                  Belum dipilih admin
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => openSubjectsModal(t)}
                                className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 text-slate-600 hover:text-emerald-800 text-[10px] font-semibold cursor-pointer"
                                title="Atur mata pelajaran pilihan admin"
                              >
                                + Mapel
                              </button>
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <p className="font-semibold text-slate-800">
                              {t.position || 'Guru Mapel'}
                            </p>
                            {t.assignedClassId && (
                              <span className="inline-block mt-0.5 px-2 py-0.5 rounded bg-teal-50 text-teal-800 text-[10px] font-bold">
                                Walas {t.assignedClassId}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-center space-y-1">
                            <div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                  t.status === 'aktif'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : t.status === 'pindah' || t.status === 'pensiun'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                {t.status}
                              </span>
                            </div>
                            <div>
                              {isApprovedAdmin ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3" />
                                  Admin ACC
                                </span>
                              ) : isPendingAdmin ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                  <Clock className="w-3 h-3" />
                                  Ajuan Admin
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400">Akun Guru</span>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setCardTeacher(t)}
                                title="Lihat & Cetak Kartu QR / Barcode No Badge"
                                className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                              >
                                <QrCode className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  handleApproveTeacherAdmin(t, !isApprovedAdmin)
                                }
                                title={
                                  isApprovedAdmin
                                    ? 'Cabut Akses Admin'
                                    : 'ACC Guru Menjadi Admin'
                                }
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                  isApprovedAdmin
                                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200'
                                }`}
                              >
                                {isApprovedAdmin ? 'Cabut Admin' : 'ACC Admin'}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTeacher(t);
                                  setIsFormOpen(true);
                                }}
                                title="Edit Data Guru"
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({
                                    mode: 'single',
                                    teacher: t,
                                    ids: [t.id],
                                  })
                                }
                                title="Hapus Data Guru"
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* ============================================================== */
        /* SUB-TAB 2: AKUN NO BADGE, MAPEL & HAK AKSES ADMIN GURU         */
        /* ============================================================== */
        <div className="space-y-5">
          {/* Pending ACC Admin Queue */}
          {pendingTeachers.length > 0 && (
            <div className="bg-amber-50/80 p-5 rounded-2xl border-2 border-amber-300 space-y-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-amber-500 text-white">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-amber-950 text-sm">
                    Ajuan Guru Menjadi Admin ({pendingTeachers.length} Menunggu ACC)
                  </h3>
                  <p className="text-xs text-amber-800">
                    Setelah di-ACC, akun guru tetap menggunakan <b>No Badge</b> yang sama, dengan <b>Menu Guru</b> dan <b>Menu Admin</b> terpisah rapi di sidebar.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {pendingTeachers.map((pt) => (
                  <div
                    key={pt.id}
                    className="bg-white p-3.5 rounded-xl border border-amber-200 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-bold text-sm text-slate-900">{pt.name}</p>
                      <p className="text-xs text-slate-500 font-mono">
                        No Badge: {pt.badgeNumber}
                        {(pt.subjects || []).length > 0
                          ? ` · Mapel: ${pt.subjects!.join(', ')}`
                          : ''}
                        {pt.assignedClassId ? ` · Walas ${pt.assignedClassId}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleApproveTeacherAdmin(pt, true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>ACC Jadi Admin</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleApproveTeacherAdmin(pt, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Tolak</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Global Portal Settings: Separated Guru Menus vs Admin Menus + Editable Biodata */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                    <SlidersHorizontal className="w-4 h-4 text-emerald-700" />
                    <span>Menu Bawaan Akun Terpadu Guru &amp; Admin</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Menu Guru selalu terpisah dari Menu Admin. Menu Admin baru muncul setelah guru di-ACC oleh Super Admin.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyGlobalPreset(DEFAULT_TEACHER_GURU_MENUS, 'Menu Guru Saja')
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700 cursor-pointer"
                  >
                    Guru Saja
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyGlobalPreset(DEFAULT_TEACHER_PORTAL_MENUS, 'Guru + Admin Standar')
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 font-semibold text-emerald-800 cursor-pointer"
                  >
                    Standar
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                  Bagian 1 · Menu Guru (Presensi Mapel &amp; Rekap Mapel)
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {GURU_MENU_OPTIONS.map((m) => {
                    const checked = globalAllowedMenus.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleToggleGlobalMenu(m.id)}
                        className={`flex items-start gap-2 p-2.5 rounded-xl border text-left text-xs cursor-pointer ${
                          checked
                            ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <p className="font-bold">{m.label}</p>
                          <p className="text-[10px] text-slate-500">{m.description}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-800">
                  Bagian 2 · Menu Admin (Aktif Setelah ACC Super Admin)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto pr-1">
                  {TOGGLEABLE_ADMIN_MENUS.map((m) => {
                    const checked = globalAllowedMenus.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleToggleGlobalMenu(m.id)}
                        className={`flex items-start gap-2 p-2 rounded-lg border text-left text-xs cursor-pointer ${
                          checked
                            ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5" />
                        )}
                        <span className="font-semibold leading-tight">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Kolom Biodata yang Boleh Diubah Mandiri oleh Guru
                </h3>
                <p className="text-[11px] text-slate-500">
                  Guru selalu boleh mengganti kata sandinya sendiri. Centang kolom di bawah jika diizinkan diubah dari Dashboard Guru.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TEACHER_EDITABLE_FIELD_OPTIONS.map((opt) => {
                  const checked = (portalConfig.editableFields || []).includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleToggleEditableField(opt.key)}
                      className={`flex items-start gap-2 p-2.5 rounded-xl border text-left text-xs cursor-pointer transition ${
                        checked
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-bold">{opt.label}</p>
                        <p className="text-[10px] text-slate-500">{opt.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Per-Teacher Account Table */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-700" />
                  <span>Daftar Akun Login No Badge Guru ({portalTeachers.length})</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Atur mata pelajaran pilihan admin untuk menu Rekap Mapel, sandi No Badge, ACC Admin, serta izin menu per guru.
                </p>
              </div>
              <div className="relative w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={portalSearch}
                  onChange={(e) => setPortalSearch(e.target.value)}
                  placeholder="Cari guru / No Badge / mapel..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {portalTeachers.map((t) => {
                const acc = teacherAccounts[t.id];
                const isOnline = isTeacherAccountOnline(acc, nowMs);
                const isApprovedAdmin =
                  t.isAdmin === true &&
                  t.adminApprovalStatus !== 'pending' &&
                  t.adminApprovalStatus !== 'rejected';
                const teacherMenus = acc?.allowedMenus ?? globalAllowedMenus;
                const isCustomMenu = Array.isArray(acc?.allowedMenus);

                return (
                  <div key={t.id} className="py-3.5 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-10 h-10 rounded-xl overflow-hidden shrink-0 ${
                            hasUploadedPhoto(t.photoUrl)
                              ? 'border border-slate-200 bg-white'
                              : 'border border-dashed border-slate-300 bg-slate-50'
                          }`}
                        >
                          {hasUploadedPhoto(t.photoUrl) ? (
                            <img
                              src={t.photoUrl}
                              alt={t.name}
                              className="w-full h-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isOnline
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              <Radio className="w-3 h-3" />
                              <span>{isOnline ? 'Online' : 'Offline'}</span>
                            </span>
                            <span className="font-bold text-sm text-slate-900">{t.name}</span>
                            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                              Badge: {t.badgeNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                acc?.isCustomPassword
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {acc?.isCustomPassword
                                ? 'Sandi Kustom'
                                : `Sandi Default (${t.badgeNumber})`}
                            </span>
                            {isApprovedAdmin && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                                Admin Disetujui
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Mapel Pilihan Admin:{' '}
                            <b className="text-slate-700">
                              {(t.subjects || []).length > 0
                                ? t.subjects!.join(', ')
                                : 'Belum ditentukan'}
                            </b>
                            {isOnline && acc?.currentTabLabel
                              ? ` · Tab: ${acc.currentTabLabel}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openSubjectsModal(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Atur Mapel Admin</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleApproveTeacherAdmin(t, !isApprovedAdmin)
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            isApprovedAdmin
                              ? 'bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800'
                              : 'bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800'
                          }`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{isApprovedAdmin ? 'Cabut Admin' : 'ACC Admin'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setEditingMenuTeacherId(
                              editingMenuTeacherId === t.id ? null : t.id
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            editingMenuTeacherId === t.id
                              ? 'bg-emerald-700 text-white'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                          }`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>{isCustomMenu ? 'Menu Khusus*' : 'Atur Menu'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingPwTeacherId(
                              editingPwTeacherId === t.id ? null : t.id
                            );
                            setNewPasswordInput('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                        >
                          <Key className="w-3.5 h-3.5" />
                          <span>Sandi</span>
                        </button>

                        {acc?.isCustomPassword && (
                          <button
                            type="button"
                            onClick={() => handleResetTeacherPassword(t)}
                            title="Reset sandi kembali ke No Badge"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reset</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {editingPwTeacherId === t.id && (
                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap items-center gap-2">
                        <input
                          type="password"
                          value={newPasswordInput}
                          onChange={(e) => setNewPasswordInput(e.target.value)}
                          placeholder="Kata sandi baru (min. 4 karakter)..."
                          className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono min-w-[220px]"
                        />
                        <button
                          type="button"
                          disabled={isSaving || newPasswordInput.trim().length < 4}
                          onClick={() => handleSaveTeacherPassword(t)}
                          className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg cursor-pointer"
                        >
                          Simpan Sandi
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPwTeacherId(null)}
                          className="px-2.5 py-1.5 text-xs text-slate-500 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    )}

                    {editingMenuTeacherId === t.id && (
                      <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-200 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold text-emerald-950">
                            Izin Menu Terpisah untuk {t.name} (No Badge {t.badgeNumber})
                          </p>
                          {isCustomMenu && (
                            <button
                              type="button"
                              onClick={() => handleResetTeacherSpecificMenus(t)}
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              Kembalikan ke Default Global
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-[10px] font-extrabold uppercase text-emerald-800">
                            Menu Guru
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {GURU_MENU_OPTIONS.map((m) => {
                              const checked = teacherMenus.includes(m.id);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => handleToggleTeacherSpecificMenu(t, m.id)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                    checked
                                      ? 'bg-white border-emerald-400 text-emerald-900'
                                      : 'bg-slate-50 border-slate-200 text-slate-500'
                                  }`}
                                >
                                  {checked ? (
                                    <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Square className="w-3.5 h-3.5 text-slate-300" />
                                  )}
                                  <span>{m.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-emerald-100">
                          <p className="text-[10px] font-extrabold uppercase text-indigo-800">
                            Menu Admin (Berlaku Setelah ACC Admin)
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {TOGGLEABLE_ADMIN_MENUS.map((m) => {
                              const checked = teacherMenus.includes(m.id);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => handleToggleTeacherSpecificMenu(t, m.id)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                    checked
                                      ? 'bg-white border-indigo-400 text-indigo-900'
                                      : 'bg-slate-50 border-slate-200 text-slate-500'
                                  }`}
                                >
                                  {checked ? (
                                    <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
                                  ) : (
                                    <Square className="w-3.5 h-3.5 text-slate-300" />
                                  )}
                                  <span>{m.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Teacher Form Modal */}
      {isFormOpen && (
        <TeacherFormModal
          teacher={editingTeacher}
          availableClasses={availableClasses}
          examSubjects={examSubjects}
          onSave={async (data) => {
            if (editingTeacher) {
              await onUpdateTeacher(editingTeacher.id, data);
              showFeedback(`Data guru "${data.name}" berhasil diperbarui.`);
            } else {
              await onAddTeacher(data);
              showFeedback(`Guru "${data.name}" (Badge: ${data.badgeNumber}) berhasil ditambahkan.`);
            }
            setIsFormOpen(false);
            setEditingTeacher(null);
          }}
          onClose={() => {
            setIsFormOpen(false);
            setEditingTeacher(null);
          }}
        />
      )}

      {/* Teacher Bulk Import Modal */}
      {isBulkImportOpen && (
        <TeacherBulkImportModal
          onImport={async (list, fileName) => {
            await onBulkImportTeachers(list, fileName);
            setIsBulkImportOpen(false);
            showFeedback(`Berhasil mengimpor ${list.length} data guru ke database.`);
          }}
          onClose={() => setIsBulkImportOpen(false)}
        />
      )}

      {/* Teacher Card Modal */}
      {cardTeacher && (
        <TeacherCardModal
          teacher={cardTeacher}
          letterhead={letterhead}
          onClose={() => setCardTeacher(null)}
        />
      )}

      {/* Edit Subject Assignment Modal (Pilihan Admin per Guru) */}
      {editingSubjectsTeacher && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="bg-emerald-800 px-5 py-3.5 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">
                  Atur Mata Pelajaran Pilihan Admin
                </h3>
                <p className="text-[11px] text-emerald-100">
                  {editingSubjectsTeacher.name} · Badge {editingSubjectsTeacher.badgeNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSubjectsTeacher(null)}
                className="p-1.5 rounded-lg hover:bg-emerald-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600">
                Mata pelajaran yang dipilih di sini menentukan daftar mapel yang tampil pada menu <b>Presensi Mata Pelajaran</b> dan <b>Rekap Presensi Mapel</b> untuk guru ini.
              </p>

              <div className="flex flex-wrap gap-1.5 p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl min-h-[44px]">
                {subjectModalTags.length === 0 ? (
                  <span className="text-xs text-slate-400">
                    Belum ada mata pelajaran dipilih.
                  </span>
                ) : (
                  subjectModalTags.map((sub) => (
                    <span
                      key={sub}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-700 text-white text-xs font-bold"
                    >
                      <span>{sub}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSubjectModalTags((prev) => prev.filter((x) => x !== sub))
                        }
                        className="hover:text-amber-300 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={subjectModalInput}
                  onChange={(e) => setSubjectModalInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addModalSubjectTag(subjectModalInput);
                    }
                  }}
                  placeholder="Ketik nama mapel baru lalu Tambah..."
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
                <button
                  type="button"
                  onClick={() => addModalSubjectTag(subjectModalInput)}
                  className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl cursor-pointer"
                >
                  Tambah
                </button>
              </div>

              {allSubjectOptions.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-500">
                    Pilih Cepat dari Daftar Mapel Sekolah:
                  </p>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                    {allSubjectOptions.map((sub) => {
                      const active = subjectModalTags.some(
                        (t) => t.toLowerCase() === sub.toLowerCase()
                      );
                      return (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => {
                            if (active) {
                              setSubjectModalTags((prev) =>
                                prev.filter((x) => x.toLowerCase() !== sub.toLowerCase())
                              );
                            } else {
                              addModalSubjectTag(sub);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            active
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {sub}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingSubjectsTeacher(null)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveTeacherSubjects}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Mapel Guru'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Edit Modal */}
      {isBulkEditOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="bg-emerald-800 px-5 py-3.5 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                Edit Massal ({selectedIds.size} Guru Terpilih)
              </h3>
              <button
                type="button"
                onClick={() => setIsBulkEditOpen(false)}
                className="p-1.5 rounded-lg hover:bg-emerald-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">
                    Mata Pelajaran yang Diampu (pisahkan dengan koma)
                  </label>
                  <select
                    value={bulkSubjectsMode}
                    onChange={(e) => setBulkSubjectsMode(e.target.value as 'add' | 'replace')}
                    className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-[11px] font-semibold"
                  >
                    <option value="add">Tambahkan ke mapel ada</option>
                    <option value="replace">Ganti seluruh mapel</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={bulkSubjectsInput}
                  onChange={(e) => setBulkSubjectsInput(e.target.value)}
                  placeholder="Kosongkan jika tidak diubah. Contoh: Matematika, Fisika"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Kelas Binaan</label>
                  <select
                    value={bulkClassId}
                    onChange={(e) => setBulkClassId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  >
                    <option value="__keep__">-- Pertahankan --</option>
                    <option value="">Kosongkan (Non-Walas)</option>
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jenis Kelamin</label>
                  <select
                    value={bulkGender}
                    onChange={(e) =>
                      setBulkGender(e.target.value as '__keep__' | 'L' | 'P')
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  >
                    <option value="__keep__">-- Pertahankan --</option>
                    <option value="L">Laki-laki (L)</option>
                    <option value="P">Perempuan (P)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status Guru</label>
                  <select
                    value={bulkStatus}
                    onChange={(e) =>
                      setBulkStatus(
                        e.target.value as '__keep__' | 'aktif' | 'nonaktif' | 'pindah' | 'pensiun'
                      )
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  >
                    <option value="__keep__">-- Pertahankan --</option>
                    <option value="aktif">Aktif</option>
                    <option value="nonaktif">Nonaktif</option>
                    <option value="pindah">Pindah</option>
                    <option value="pensiun">Pensiun</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ACC Admin Terpadu
                  </label>
                  <select
                    value={bulkAdminState}
                    onChange={(e) =>
                      setBulkAdminState(e.target.value as '__keep__' | 'approved' | 'none')
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  >
                    <option value="__keep__">-- Pertahankan --</option>
                    <option value="approved">ACC Sebagai Admin</option>
                    <option value="none">Cabut Status Admin</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Jabatan / Tugas</label>
                <input
                  type="text"
                  value={bulkPosition}
                  onChange={(e) => setBulkPosition(e.target.value)}
                  placeholder="Kosongkan jika tidak diubah..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBulkEditOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl font-semibold text-slate-600 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleApplyBulkEdit}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : 'Terapkan Perubahan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              {confirmDelete.mode === 'bulk'
                ? `Hapus ${confirmDelete.ids.length} Guru Terpilih?`
                : `Hapus Guru "${confirmDelete.teacher?.name}"?`}
            </h3>
            <p className="text-xs text-slate-600">
              Data master guru dan akun login No Badge terkait akan dihapus secara permanen dari database.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = confirmDelete;
                  setConfirmDelete(null);
                  if (target.mode === 'bulk') {
                    await onDeleteTeachersBulk(target.ids);
                    setSelectedIds(new Set());
                    showFeedback(`${target.ids.length} data guru berhasil dihapus.`);
                  } else if (target.teacher) {
                    await onDeleteTeacher(target.teacher.id);
                    showFeedback(`Guru "${target.teacher.name}" berhasil dihapus.`);
                  }
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Ya, Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
