import React, { useState } from 'react';
import {
  StudentAccountRecord,
  StudentPortalConfig,
  TeacherAccountRecord,
  TeacherPortalConfig,
  User,
} from '../types';
import {
  DEFAULT_SIDEBAR_MENU_ORDER,
  GURU_MENU_IDS,
  getUserAllowedMenus,
  mergeWithDefaultMenuOrder,
  sortMenuItemsByOrder,
} from '../utils/permissions';
import { hasUploadedPhoto } from '../utils/imageUtils';
import {
  LayoutDashboard,
  QrCode,
  CalendarCheck2,
  FileSpreadsheet,
  Users,
  Clock,
  MessageSquare,
  Server,
  ShieldCheck,
  X,
  Database,
  UserMinus,
  PanelLeftClose,
  Award,
  GraduationCap,
  Megaphone,
  UserCog,
  School,
  FileCheck2,
  BookOpen,
  Eye,
  Trophy,
  SlidersHorizontal,
  ClipboardCheck,
  Briefcase,
  BookMarked,
  Table2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  GripVertical,
  RotateCcw,
  Check,
  ClipboardList,
} from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  currentUser: User;
  studentPortalConfig?: StudentPortalConfig;
  studentAccount?: StudentAccountRecord;
  teacherPortalConfig?: TeacherPortalConfig;
  teacherAccount?: TeacherAccountRecord;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isDesktopOpen: boolean;
  onToggleDesktop: () => void;
  totalAlpaToday: number;
  pendingUsersCount?: number;
  unreadAlertsCount?: number;
  pinnedAnnouncementsCount?: number;
  activeExamsCount?: number;
  activeRemedialExamsCount?: number;
  liveExamAlertsCount?: number;
  menuOrder?: string[];
  onSaveMenuOrder?: (nextOrder: string[]) => Promise<void> | void;
  profilePhotoUrl?: string;
}

export function Sidebar({
  currentTab,
  onTabChange,
  currentUser,
  studentPortalConfig,
  studentAccount,
  teacherPortalConfig,
  teacherAccount,
  isMobileOpen,
  onCloseMobile,
  isDesktopOpen,
  onToggleDesktop,
  totalAlpaToday,
  pendingUsersCount = 0,
  unreadAlertsCount = 0,
  pinnedAnnouncementsCount = 0,
  activeExamsCount = 0,
  activeRemedialExamsCount = 0,
  liveExamAlertsCount = 0,
  menuOrder,
  onSaveMenuOrder,
  profilePhotoUrl,
}: SidebarProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const [isReordering, setIsReordering] = useState(false);
  const [draggedMenuId, setDraggedMenuId] = useState<string | null>(null);
  const allowedMenus = getUserAllowedMenus(
    currentUser,
    studentPortalConfig,
    studentAccount,
    teacherPortalConfig,
    teacherAccount
  );

  const isUnifiedTeacher = Boolean(currentUser.teacherId);
  const isApprovedTeacherAdmin =
    isUnifiedTeacher &&
    currentUser.isAdmin === true &&
    currentUser.approvalStatus !== 'pending' &&
    currentUser.approvalStatus !== 'rejected';

  const allNavItems = [
    {
      id: 'dashboard_siswa',
      label: 'Dashboard Siswa',
      icon: <GraduationCap className="w-4 h-4 text-amber-400" />,
      badge: currentUser.assignedClassId || undefined,
      superAdminOnly: false,
    },
    {
      id: 'profil_siswa',
      label: 'Edit Profil Siswa',
      icon: <UserCog className="w-4 h-4 text-emerald-400" />,
      badge: 'Profil',
      superAdminOnly: false,
    },
    {
      id: 'dashboard_guru',
      label: 'Dashboard Guru',
      icon: <Briefcase className="w-4 h-4 text-emerald-400" />,
      badge: isApprovedTeacherAdmin ? 'Akun' : 'Guru',
      superAdminOnly: false,
    },
    {
      id: 'presensi_mapel',
      label: 'Presensi Mata Pelajaran',
      icon: <BookMarked className="w-4 h-4 text-emerald-400" />,
      badge: 'Mapel',
      superAdminOnly: false,
    },
    {
      id: 'rekap_mapel',
      label: 'Rekap Presensi Mapel',
      icon: <Table2 className="w-4 h-4 text-amber-400" />,
      badge: currentUser.role === 'siswa' ? 'Pribadi' : 'PDF/XLS',
      superAdminOnly: false,
    },
    {
      id: 'remedial',
      label: currentUser.role === 'siswa' ? 'Remedial & Nilai Mapel' : 'Remedial & Pelanggaran',
      icon: <ClipboardList className="w-4 h-4 text-rose-400" />,
      badge: currentUser.role === 'siswa' ? 'Per Mapel' : 'Nilai',
      superAdminOnly: false,
    },
    {
      id: 'dashboard',
      label: 'Dashboard & Monitoring',
      icon: <LayoutDashboard className="w-4 h-4" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'walas',
      label: currentUser.assignedClassId
        ? `Menu Walas (${currentUser.assignedClassId})`
        : 'Menu Wali Kelas',
      icon: <GraduationCap className="w-4 h-4 text-amber-400" />,
      badge: currentUser.assignedClassId || undefined,
      superAdminOnly: false,
    },
    {
      id: 'scanner',
      label: 'Pindai QR Code',
      icon: <QrCode className="w-4 h-4 text-emerald-500" />,
      badge: 'Live',
      superAdminOnly: false,
    },
    {
      id: 'presensi',
      label: 'Presensi Harian',
      icon: <CalendarCheck2 className="w-4 h-4" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'organisasi',
      label: 'Absensi Organisasi (OSIS)',
      icon: <Award className="w-4 h-4 text-amber-400" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'izin_sakit_alpa',
      label: 'Input Izin / Sakit / Alpa',
      icon: <UserMinus className="w-4 h-4 text-amber-400" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'rekap',
      label: 'Rekap Bulanan (PDF/XLS)',
      icon: <FileSpreadsheet className="w-4 h-4 text-amber-500" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'pengumuman',
      label: 'Pengumuman & Catatan',
      icon: <Megaphone className="w-4 h-4 text-amber-400" />,
      badge: pinnedAnnouncementsCount > 0 ? `${pinnedAnnouncementsCount} Pin` : undefined,
      superAdminOnly: false,
    },
    {
      id: 'database',
      label: 'Database & Upload Bersama',
      icon: <Database className="w-4 h-4 text-teal-400" />,
      badge: 'Sync',
      superAdminOnly: false,
    },
    {
      id: 'siswa',
      label: 'Pengelolaan Siswa',
      icon: <Users className="w-4 h-4" />,
      badge: undefined,
      superAdminOnly: true,
    },
    {
      id: 'guru',
      label: 'Kelola Guru',
      icon: <Briefcase className="w-4 h-4 text-amber-400" />,
      badge: undefined,
      superAdminOnly: true,
    },
    {
      id: 'kelas',
      label: 'Kelola Kelas & Walas',
      icon: <School className="w-4 h-4 text-teal-400" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'mata_pelajaran',
      label: 'Mata Pelajaran',
      icon: <BookOpen className="w-4 h-4 text-emerald-400" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'kategori',
      label: 'Kategori & Jadwal Sesi',
      icon: <Clock className="w-4 h-4" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'notifikasi',
      label: 'Notifikasi Orang Tua',
      icon: <MessageSquare className="w-4 h-4 text-emerald-600" />,
      badge: totalAlpaToday > 0 ? `${totalAlpaToday} WA` : undefined,
      superAdminOnly: false,
    },
    {
      id: 'pengaturan_ujian',
      label: 'Pengaturan Ujian',
      icon: <SlidersHorizontal className="w-4 h-4 text-amber-400" />,
      badge: activeExamsCount > 0 ? `${activeExamsCount} Pusat` : 'Pusat',
      superAdminOnly: true,
    },
    {
      id: 'ujian',
      label: currentUser.role === 'siswa' ? 'Ujian Online' : 'Ujian & Pengawasan',
      icon: <FileCheck2 className="w-4 h-4 text-amber-400" />,
      badge: activeExamsCount > 0 ? `${activeExamsCount} Aktif` : undefined,
      superAdminOnly: false,
    },
    {
      id: 'ujian_soal',
      label: 'Guru & Bank Soal',
      icon: <BookOpen className="w-4 h-4 text-emerald-400" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'ujian_pantau',
      label: 'Pemantauan Ujian',
      icon: <Eye className="w-4 h-4 text-rose-400" />,
      badge:
        liveExamAlertsCount > 0
          ? `${liveExamAlertsCount} Curang`
          : activeExamsCount > 0
          ? 'Live'
          : undefined,
      superAdminOnly: false,
    },
    {
      id: 'ujian_rekap',
      label: 'Rekap Hasil Jawaban',
      icon: <ClipboardCheck className="w-4 h-4 text-sky-400" />,
      badge: 'Mapel',
      superAdminOnly: false,
    },
    {
      id: 'ujian_remedial',
      label: 'Ujian Remedial',
      icon: <ClipboardList className="w-4 h-4 text-rose-400" />,
      badge: activeRemedialExamsCount > 0 ? `${activeRemedialExamsCount} Aktif` : undefined,
      superAdminOnly: false,
    },
    {
      id: 'ranking_semester',
      label: currentUser.role === 'siswa' ? 'Cek Ranking Semester' : 'Cek & Input Ranking',
      icon: <Trophy className="w-4 h-4 text-amber-400" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'sync',
      label: 'Sinkronisasi API Pusat',
      icon: <Server className="w-4 h-4" />,
      badge: undefined,
      superAdminOnly: true,
    },
    {
      id: 'student_admin',
      label: 'Pengaturan Akun Siswa',
      icon: <UserCog className="w-4 h-4 text-emerald-400" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'student_announcements',
      label: 'Pengumuman Siswa',
      icon: <Megaphone className="w-4 h-4 text-emerald-400" />,
      badge: undefined,
      superAdminOnly: false,
    },
    {
      id: 'akses',
      label: 'Kontrol & Kelola Admin',
      icon: <ShieldCheck className="w-4 h-4" />,
      badge:
        unreadAlertsCount > 0 && pendingUsersCount > 0
          ? `${pendingUsersCount} ACC · ${unreadAlertsCount}`
          : unreadAlertsCount > 0
          ? `${unreadAlertsCount} Notif`
          : pendingUsersCount > 0
          ? `${pendingUsersCount} ACC`
          : undefined,
      superAdminOnly: true,
    },
  ].filter((item) => {
    if (currentUser.role === 'siswa') {
      return (
        (item.id === 'dashboard_siswa' ||
          item.id === 'profil_siswa' ||
          item.id === 'ujian' ||
          item.id === 'ujian_remedial' ||
          item.id === 'ranking_semester' ||
          item.id === 'rekap_mapel' ||
          item.id === 'remedial') &&
        allowedMenus.has(item.id)
      );
    }
    if (item.id === 'dashboard_siswa' || item.id === 'profil_siswa') {
      return false;
    }
    if (item.id === 'dashboard_guru') {
      return isUnifiedTeacher && allowedMenus.has('dashboard_guru');
    }
    if (
      isSuperAdmin &&
      (item.id === 'ujian' ||
        item.id === 'ujian_soal' ||
        item.id === 'ujian_pantau' ||
        item.id === 'ujian_rekap')
    ) {
      return false;
    }
    if (item.id === 'ujian_rekap') {
      return allowedMenus.has('ujian_pantau');
    }
    return isSuperAdmin || (!item.superAdminOnly && allowedMenus.has(item.id));
  });

  const orderedAllNavItems = sortMenuItemsByOrder(allNavItems, menuOrder);

  const guruMenuItems = orderedAllNavItems.filter((item) => GURU_MENU_IDS.has(item.id));
  const adminMenuItems = orderedAllNavItems.filter((item) => !GURU_MENU_IDS.has(item.id));

  // For unified teacher+admin accounts, keep Guru menus & Admin menus cleanly separated on the same account
  const activeUnifiedMode: 'guru' | 'admin' =
    isUnifiedTeacher && isApprovedTeacherAdmin && adminMenuItems.length > 0
      ? GURU_MENU_IDS.has(currentTab) && guruMenuItems.length > 0
        ? 'guru'
        : 'admin'
      : 'guru';

  const navItems =
    isUnifiedTeacher && isApprovedTeacherAdmin && adminMenuItems.length > 0
      ? activeUnifiedMode === 'guru'
        ? guruMenuItems
        : adminMenuItems
      : orderedAllNavItems;

  const moveVisibleMenuStep = (itemId: string, direction: -1 | 1) => {
    if (!onSaveMenuOrder) return;
    const visIdx = navItems.findIndex((i) => i.id === itemId);
    const targetVisIdx = visIdx + direction;
    if (visIdx < 0 || targetVisIdx < 0 || targetVisIdx >= navItems.length) return;
    const targetId = navItems[targetVisIdx].id;

    const fullOrder = mergeWithDefaultMenuOrder(menuOrder);
    const idxA = fullOrder.indexOf(itemId);
    const idxB = fullOrder.indexOf(targetId);
    if (idxA < 0 || idxB < 0) return;

    const nextOrder = [...fullOrder];
    nextOrder[idxA] = targetId;
    nextOrder[idxB] = itemId;
    onSaveMenuOrder(nextOrder);
  };

  const moveMenuByDrop = (sourceId: string, targetId: string) => {
    if (!onSaveMenuOrder || sourceId === targetId) return;
    const fullOrder = mergeWithDefaultMenuOrder(menuOrder);
    const fromIdx = fullOrder.indexOf(sourceId);
    const toIdx = fullOrder.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const nextOrder = [...fullOrder];
    const [removed] = nextOrder.splice(fromIdx, 1);
    const insertIdx = nextOrder.indexOf(targetId);
    nextOrder.splice(fromIdx < toIdx ? insertIdx + 1 : insertIdx, 0, removed);
    onSaveMenuOrder(nextOrder);
  };

  return (
    <>
      {/* Mobile backdrop */}
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* Sidebar aside - collapsible on both mobile and desktop */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 bg-slate-900 text-slate-300 flex flex-col justify-between transition-transform duration-200 border-r border-slate-800 shadow-2xl lg:shadow-none ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${isDesktopOpen ? 'lg:translate-x-0' : 'lg:-translate-x-full'}`}
      >
        <div>
          {/* Top Header with Desktop Collapse & Mobile Close */}
          <div className="flex items-center justify-between p-4 border-b border-slate-800/80">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                IT
              </div>
              <div className="min-w-0">
                <p className="font-extrabold text-white text-xs tracking-wider uppercase truncate">
                  SMA IT AL ITTIHAD
                </p>
                <p className="text-[10px] text-emerald-400 font-medium truncate">Presensi Digital</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleDesktop}
              title="Tutup Menu Samping"
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              aria-label="Tutup Menu"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onCloseMobile}
              title="Tutup Menu"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 lg:hidden transition cursor-pointer"
              aria-label="Tutup Menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Separated Menu Mode Switcher for Unified Guru + Admin Account */}
          {isUnifiedTeacher && isApprovedTeacherAdmin && adminMenuItems.length > 0 && (
            <div className="px-3 pt-3">
              <div className="p-1 rounded-xl bg-slate-950 border border-slate-800 grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const target = guruMenuItems[0]?.id || 'dashboard_guru';
                    onTabChange(target);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeUnifiedMode === 'guru'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  <span>Menu Guru</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const preferred =
                      adminMenuItems.find((i) => i.id === 'walas')?.id ||
                      adminMenuItems[0]?.id;
                    if (preferred) onTabChange(preferred);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeUnifiedMode === 'admin'
                      ? 'bg-amber-500 text-slate-950 shadow-xs font-extrabold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Menu Admin</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500 text-center mt-1.5">
                {activeUnifiedMode === 'guru'
                  ? 'Mode Guru: Presensi & Rekap Mapel'
                  : 'Mode Admin: Pengelolaan Sekolah'}
              </p>
            </div>
          )}

          {/* Nav List */}
          <nav className="p-3 space-y-1 overflow-y-auto max-h-[calc(100vh-200px)]">
            <div className="px-2 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center justify-between gap-2">
              <span className="truncate">
                {isUnifiedTeacher
                  ? activeUnifiedMode === 'admin'
                    ? 'Menu Admin Sekolah'
                    : 'Menu Portal Guru'
                  : 'Menu Utama'}
              </span>

              {isSuperAdmin && onSaveMenuOrder && (
                <button
                  type="button"
                  onClick={() => setIsReordering((p) => !p)}
                  title={isReordering ? 'Selesai Mengatur Urutan' : 'Ubah Urutan Menu Sidebar'}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold normal-case tracking-normal transition cursor-pointer shrink-0 ${
                    isReordering
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                  }`}
                >
                  {isReordering ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Selesai</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpDown className="w-3 h-3" />
                      <span>Urutkan</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {isSuperAdmin && isReordering && onSaveMenuOrder && (
              <div className="mx-1 mb-2 p-2 rounded-xl bg-amber-500/10 border border-amber-400/30 flex items-center justify-between gap-2">
                <p className="text-[10px] text-amber-200 leading-tight">
                  Seret item atau klik panah ↑/↓ untuk mengatur urutan.
                </p>
                <button
                  type="button"
                  onClick={() => onSaveMenuOrder([...DEFAULT_SIDEBAR_MENU_ORDER])}
                  title="Kembalikan urutan default"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
            )}

            {navItems.map((item, idx) => {
              const isActive = currentTab === item.id;

              if (isSuperAdmin && isReordering) {
                const isDragging = draggedMenuId === item.id;
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDraggedMenuId(item.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedMenuId) {
                        moveMenuByDrop(draggedMenuId, item.id);
                        setDraggedMenuId(null);
                      }
                    }}
                    onDragEnd={() => setDraggedMenuId(null)}
                    className={`w-full flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold border transition cursor-grab active:cursor-grabbing ${
                      isDragging
                        ? 'opacity-50 bg-slate-800 border-amber-400 text-white'
                        : 'bg-slate-800/60 border-slate-700/80 text-slate-200 hover:border-amber-400/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate text-[11px]">{item.label}</span>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveVisibleMenuStep(item.id, -1)}
                        title="Naikkan"
                        className="p-1 rounded bg-slate-700 hover:bg-slate-600 disabled:opacity-30 text-white cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === navItems.length - 1}
                        onClick={() => moveVisibleMenuStep(item.id, 1)}
                        title="Turunkan"
                        className="p-1 rounded bg-slate-700 hover:bg-slate-600 disabled:opacity-30 text-white cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onTabChange(item.id);
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    isActive
                      ? activeUnifiedMode === 'admin' && isUnifiedTeacher
                        ? 'bg-gradient-to-r from-amber-600 to-amber-700 text-white shadow-md font-bold'
                        : 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white shadow-md shadow-emerald-950 font-bold'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`}>
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </div>

                  {item.badge && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                        item.badge === 'Live'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : item.badge === 'Pusat' || item.badge.endsWith('Pusat')
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : item.badge === 'Aktif'
                          ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                          : item.badge === 'Sync'
                          ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                          : item.badge === 'Mapel' || item.badge === 'PDF/XLS'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom User Card in Sidebar */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/40">
          <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center gap-2.5">
            {currentUser.role === 'siswa' || Boolean(currentUser.teacherId) ? (
              <div
                className={`w-8 h-8 rounded-lg overflow-hidden flex items-center justify-center flex-shrink-0 ${
                  hasUploadedPhoto(profilePhotoUrl)
                    ? 'border border-slate-700 bg-slate-800'
                    : 'border border-dashed border-slate-600 bg-slate-950'
                }`}
              >
                {hasUploadedPhoto(profilePhotoUrl) ? (
                  <img
                    src={profilePhotoUrl}
                    alt={currentUser.name}
                    className="w-full h-full object-cover"
                  />
                ) : null}
              </div>
            ) : (
              <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white font-bold text-xs flex items-center justify-center flex-shrink-0 overflow-hidden">
                {hasUploadedPhoto(profilePhotoUrl) ? (
                  <img
                    src={profilePhotoUrl}
                    alt={currentUser.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  currentUser.name.charAt(0)
                )}
              </div>
            )}
            <div className="overflow-hidden">
              <p className="text-xs font-bold text-white truncate">{currentUser.name}</p>
              <p className="text-[10px] text-amber-400 font-medium capitalize truncate">
                {isUnifiedTeacher
                  ? `Badge ${currentUser.username}${
                      isApprovedTeacherAdmin ? ' · Guru + Admin' : ' · Guru'
                    }`
                  : currentUser.role === 'walas'
                  ? `Walas${currentUser.assignedClassId ? ` · Kelas ${currentUser.assignedClassId}` : ''}`
                  : currentUser.role === 'siswa'
                  ? `Siswa${currentUser.assignedClassId ? ` · ${currentUser.assignedClassId}` : ''}`
                  : currentUser.role.replace('_', ' ')}
              </p>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
