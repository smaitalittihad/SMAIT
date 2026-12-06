import React from 'react';
import { StudentAccountRecord, StudentPortalConfig, User } from '../types';
import { getUserAllowedMenus } from '../utils/permissions';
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
  HardDrive,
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
} from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  currentUser: User;
  studentPortalConfig?: StudentPortalConfig;
  studentAccount?: StudentAccountRecord;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isDesktopOpen: boolean;
  onToggleDesktop: () => void;
  totalAlpaToday: number;
  pendingUsersCount?: number;
  unreadAlertsCount?: number;
  pinnedAnnouncementsCount?: number;
  activeExamsCount?: number;
  liveExamAlertsCount?: number;
  isDriveConnected?: boolean;
}

export function Sidebar({
  currentTab,
  onTabChange,
  currentUser,
  studentPortalConfig,
  studentAccount,
  isMobileOpen,
  onCloseMobile,
  isDesktopOpen,
  onToggleDesktop,
  totalAlpaToday,
  pendingUsersCount = 0,
  unreadAlertsCount = 0,
  pinnedAnnouncementsCount = 0,
  activeExamsCount = 0,
  liveExamAlertsCount = 0,
  isDriveConnected = false,
}: SidebarProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const allowedMenus = getUserAllowedMenus(currentUser, studentPortalConfig, studentAccount);

  const navItems = [
    {
      id: 'dashboard_siswa',
      label: 'Dashboard Siswa',
      icon: <GraduationCap className="w-4 h-4 text-amber-400" />,
      badge: currentUser.assignedClassId || undefined,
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
      id: 'drive',
      label: 'Arsip Google Drive',
      icon: <HardDrive className="w-4 h-4 text-blue-400" />,
      badge: isDriveConnected ? 'Aktif' : undefined,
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
      id: 'kelas',
      label: 'Kelola Kelas & Walas',
      icon: <School className="w-4 h-4 text-teal-400" />,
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
          item.id === 'ujian' ||
          item.id === 'ranking_semester') &&
        allowedMenus.has(item.id)
      );
    }
    if (item.id === 'dashboard_siswa') {
      return false;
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
      return allowedMenus.has('ujian_pantau') || allowedMenus.has('ujian_rekap');
    }
    return isSuperAdmin || (!item.superAdminOnly && allowedMenus.has(item.id));
  });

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

          {/* Nav List */}
          <nav className="p-3 space-y-1 overflow-y-auto max-h-[calc(100vh-150px)]">
            <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              Menu Utama
            </div>

            {navItems.map((item) => {
              const isActive = currentTab === item.id;

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onTabChange(item.id);
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white shadow-md shadow-emerald-950 font-bold'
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
                          : item.badge === 'Mapel'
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
            <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white font-bold text-xs flex items-center justify-center flex-shrink-0">
              {currentUser.name.charAt(0)}
            </div>
            <div className="overflow-hidden">
              <p className="text-xs font-bold text-white truncate">{currentUser.name}</p>
              <p className="text-[10px] text-amber-400 font-medium capitalize truncate">
                {currentUser.role === 'walas'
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
