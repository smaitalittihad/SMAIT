import { useState, useEffect } from 'react';
import { User, ApiSyncConfig } from '../types';
import { SchoolLogo } from './common/SchoolLogo';
import { hasUploadedPhoto } from '../utils/imageUtils';
import {
  Clock,
  QrCode,
  RefreshCw,
  LogOut,
  ChevronDown,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
} from 'lucide-react';

interface NavbarProps {
  currentUser: User;
  apiConfig: ApiSyncConfig;
  isDesktopSidebarOpen: boolean;
  onToggleDesktopSidebar: () => void;
  onToggleSidebarMobile: () => void;
  onOpenScanner: () => void;
  onOpenSync: () => void;
  onOpenExamSettings?: () => void;
  onLogout: () => void;
  canScan?: boolean;
  profilePhotoUrl?: string;
}

export function Navbar({
  currentUser,
  apiConfig,
  isDesktopSidebarOpen,
  onToggleDesktopSidebar,
  onToggleSidebarMobile,
  onOpenScanner,
  onOpenSync,
  onOpenExamSettings,
  onLogout,
  canScan = true,
  profilePhotoUrl,
}: NavbarProps) {
  const [timeStr, setTimeStr] = useState('');
  const [dateStr, setDateStr] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const isSuperAdmin = currentUser.role === 'super_admin';

  useEffect(() => {
    const docAny = document as Document & {
      webkitFullscreenElement?: Element | null;
    };
    const syncFullscreen = () => {
      setIsFullscreen(Boolean(document.fullscreenElement || docAny.webkitFullscreenElement));
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      const docAny = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      if (!document.fullscreenElement && !docAny.webkitFullscreenElement) {
        if (docEl.requestFullscreen) {
          await docEl.requestFullscreen();
        } else if (docEl.webkitRequestFullscreen) {
          await Promise.resolve(docEl.webkitRequestFullscreen());
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (docAny.webkitExitFullscreen) {
          await Promise.resolve(docAny.webkitExitFullscreen());
        }
      }
    } catch {
      // Ignore if fullscreen is blocked by iframe/browser policy
    }
  };

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeStr(
        now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB'
      );
      setDateStr(now.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }));
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 md:px-6 py-3 transition-all">
      <div className="flex items-center justify-between gap-4">
        {/* Left: Sidebar Toggle (Mobile + Desktop) & Brand */}
        <div className="flex items-center gap-3">
          {/* Mobile drawer toggle */}
          <button
            type="button"
            onClick={onToggleSidebarMobile}
            title="Buka / Tutup Menu"
            className="p-2 rounded-xl text-slate-600 hover:bg-slate-100 lg:hidden transition cursor-pointer"
            aria-label="Buka / Tutup Menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Desktop sidebar open/close toggle */}
          <button
            type="button"
            onClick={onToggleDesktopSidebar}
            title={isDesktopSidebarOpen ? 'Tutup Menu Samping' : 'Buka Menu Samping'}
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200/80 transition cursor-pointer whitespace-nowrap shrink-0 text-xs font-semibold"
            aria-label={isDesktopSidebarOpen ? 'Tutup Menu' : 'Buka Menu'}
          >
            {isDesktopSidebarOpen ? (
              <PanelLeftClose className="w-4 h-4 text-emerald-700" />
            ) : (
              <PanelLeftOpen className="w-4 h-4 text-emerald-700" />
            )}
            <span>{isDesktopSidebarOpen ? 'Tutup Menu' : 'Buka Menu'}</span>
          </button>

          <div className="flex items-center gap-3">
            <SchoolLogo size="md" />
            <div className="hidden sm:block">
              <div className="flex items-center gap-2">
                <h1 className="font-extrabold text-slate-900 text-base leading-tight tracking-tight whitespace-nowrap">
                  SMA IT AL ITTIHAD
                </h1>
              </div>
              <p className="text-[11px] text-emerald-800 font-medium whitespace-nowrap">
                Sistem Presensi Siswa &amp; Sholat Berjamaah Real-Time
              </p>
            </div>
          </div>
        </div>

        {/* Center: Live Clock & Date */}
        <div className="hidden md:flex items-center gap-3 px-3.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-600">
          <div className="flex items-center gap-1.5 font-mono tabular-nums font-bold text-slate-900">
            <Clock className="w-3.5 h-3.5 text-emerald-600" />
            <span>{timeStr}</span>
          </div>
          <span className="text-slate-300">|</span>
          <span className="font-medium text-slate-700 whitespace-nowrap">{dateStr}</span>
        </div>

        {/* Right: Quick Scan, Fullscreen, API Status & User Menu */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Fullscreen Toggle Button */}
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Keluar Layar Penuh' : 'Mode Layar Penuh'}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4 text-emerald-700" />
            ) : (
              <Maximize2 className="w-4 h-4 text-emerald-700" />
            )}
            <span className="hidden xl:inline">{isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen'}</span>
          </button>

          {/* Dedicated Super Admin Exam Hub Button */}
          {isSuperAdmin && onOpenExamSettings && (
            <button
              type="button"
              onClick={onOpenExamSettings}
              title="Pusat Pengaturan Ujian, Mapel Per Angkatan/Kelas & Pemantauan"
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-700" />
              <span>Pengaturan Ujian</span>
            </button>
          )}

          {/* Central Cloud API Status (Super Admin only) */}
          {isSuperAdmin && (
            <button
              type="button"
              onClick={onOpenSync}
              title={`Status Sinkronisasi API: ${apiConfig.lastSyncMessage || 'Aktif'}`}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              <span>API Pusat</span>
            </button>
          )}

          {/* Direct Scan QR Button */}
          {canScan && (
            <button
              type="button"
              onClick={onOpenScanner}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs shadow-sm transition active:scale-95 cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-4 h-4 text-amber-300" />
              <span className="hidden sm:inline">Pindai QR</span>
            </button>
          )}

          {/* User Profile Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center gap-2 p-1.5 pr-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition cursor-pointer"
            >
              {currentUser.role === 'siswa' || Boolean(currentUser.teacherId) ? (
                <div
                  className={`w-7 h-7 rounded-lg overflow-hidden flex items-center justify-center shrink-0 ${
                    hasUploadedPhoto(profilePhotoUrl)
                      ? 'border border-slate-200 bg-white'
                      : 'border border-dashed border-slate-300 bg-slate-100'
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
                <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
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
              <div className="text-left hidden sm:block">
                <p className="text-xs font-bold text-slate-800 leading-tight max-w-[120px] truncate">
                  {currentUser.name.split(',')[0]}
                </p>
                <p className="text-[10px] text-slate-400 font-semibold capitalize">
                  {currentUser.role === 'walas'
                    ? `Walas${currentUser.assignedClassId ? ` (${currentUser.assignedClassId})` : ''}`
                    : currentUser.role === 'siswa'
                    ? `Siswa${currentUser.assignedClassId ? ` (${currentUser.assignedClassId})` : ''}`
                    : currentUser.role.replace('_', ' ')}
                </p>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {isDropdownOpen && (
              <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-white shadow-2xl border border-slate-200 p-2 z-50 animate-fade-in text-xs">
                <div className="px-3 py-2 border-b border-slate-100">
                  <p className="font-bold text-slate-900">{currentUser.name}</p>
                  <p className="text-slate-400 font-mono text-[10px]">@{currentUser.username}</p>
                  <span className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 uppercase">
                    {currentUser.role === 'walas'
                      ? `WALAS${currentUser.assignedClassId ? ` · KELAS ${currentUser.assignedClassId}` : ''}`
                      : currentUser.role === 'siswa'
                      ? `SISWA${currentUser.assignedClassId ? ` · ${currentUser.assignedClassId}` : ''}`
                      : currentUser.role.replace('_', ' ')}
                  </span>
                </div>

                <div className="pt-1.5">
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        onOpenSync();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-100 flex items-center gap-2 transition cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4 text-emerald-600" />
                      <span>Sinkronisasi Data Pusat</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsDropdownOpen(false);
                      onLogout();
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 flex items-center gap-2 transition font-medium cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{currentUser.role === 'siswa' ? 'Keluar Portal Siswa' : 'Keluar Portal Admin'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
