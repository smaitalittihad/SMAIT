import React, { useState, useEffect } from 'react';
import { Student, StudentAccountRecord, User, UserRole } from '../../types';
import { SchoolLogo } from '../common/SchoolLogo';
import { hashPassword, sanitizeDocId } from '../../services/crypto';
import { FirestoreService } from '../../services/firestoreService';
import { DEFAULT_USERS } from '../../services/storage';
import { DEFAULT_REGULAR_ADMIN_MENUS, DEFAULT_WALAS_MENUS } from '../../utils/permissions';
import { getLocalDateStr } from '../../utils/dateUtils';
import {
  MAX_REGISTRATIONS_PER_DEVICE_PER_DAY,
  readLocalDailyRegistrations,
  writeLocalDailyRegistrations,
} from '../../utils/deviceRegistrationLimit';
import {
  Lock,
  User as UserIcon,
  LogIn,
  ShieldCheck,
  AlertCircle,
  Eye,
  EyeOff,
  Database,
  Loader2,
  UserPlus,
  Mail,
  CheckCircle,
  Maximize2,
  Minimize2,
  GraduationCap,
  ShieldAlert,
} from 'lucide-react';

const PRIMARY_ADMIN_EMAIL = 'alkis.saputra48@guru.sma.belajar.id';
const PRIMARY_ALKIS_DIGEST = '1485345f298cbc9e7381a18f4d08710fd30e67da5f0613d713ad97d87d2a1f46';

interface LoginModalProps {
  onLoginSuccess: (user: User, driveToken?: string) => void;
  onRegisterUser?: (user: User) => Promise<void> | void;
  onRegisterStudent?: (payload: {
    existingStudent?: Student;
    newStudentData?: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>;
    passwordHash: string;
  }) => Promise<Student | void> | Student | void;
  onGoogleAdminLogin?: () => Promise<{ email: string; accessToken: string } | null>;
  users: User[];
  students?: Student[];
  studentAccounts?: Record<string, StudentAccountRecord>;
  availableClasses?: string[];
  isDbSyncing?: boolean;
  schoolName?: string;
  yayasanName?: string;
  motto?: string;
}

export function LoginModal({
  onLoginSuccess,
  onRegisterUser,
  onRegisterStudent,
  onGoogleAdminLogin,
  users,
  students = [],
  studentAccounts = {},
  availableClasses = [],
  isDbSyncing = false,
  schoolName = 'SMA IT AL ITTIHAD',
  yayasanName = 'YAYASAN KESATUAN PENDIDIKAN ISLAM AL ITTIHAD',
}: LoginModalProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');

  // Login states
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  // Registration states
  const [regAccountCategory, setRegAccountCategory] = useState<'staff' | 'siswa'>('staff');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regRole, setRegRole] = useState<UserRole>('guru');
  const [regClassId, setRegClassId] = useState(availableClasses[0] || '');
  const [regCustomClass, setRegCustomClass] = useState('');
  const [regNis, setRegNis] = useState('');
  const [regNisn, setRegNisn] = useState('');
  const [regStudentGender, setRegStudentGender] = useState<'L' | 'P'>('L');
  const [regParentName, setRegParentName] = useState('');
  const [regParentPhone, setRegParentPhone] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Per-device daily registration limit state
  const [deviceQuota, setDeviceQuota] = useState(() => readLocalDailyRegistrations());

  // Feedback states
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  useEffect(() => {
    let active = true;
    const today = getLocalDateStr();
    const local = readLocalDailyRegistrations(today);
    setDeviceQuota(local);
    FirestoreService.getDeviceRegistrationCount(local.deviceId, today)
      .then((remoteCount) => {
        if (!active) return;
        const merged = Math.max(local.count, remoteCount);
        if (merged !== local.count) {
          writeLocalDailyRegistrations(local.deviceId, today, merged);
        }
        setDeviceQuota({ deviceId: local.deviceId, date: today, count: merged });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authMode]);

  const remainingDeviceQuota = Math.max(
    0,
    MAX_REGISTRATIONS_PER_DEVICE_PER_DAY - deviceQuota.count
  );
  const isDeviceQuotaReached = deviceQuota.count >= MAX_REGISTRATIONS_PER_DEVICE_PER_DAY;

  const tryEnterFullscreen = async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore if blocked by iframe/browser policy
    }
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore browser fullscreen restriction
    }
  };

  const isAuthorizedAdmin = (u: User) =>
    u.role === 'super_admin' ||
    (u.isAdmin === true && u.approvalStatus !== 'pending' && u.approvalStatus !== 'rejected') ||
    u.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    void tryEnterFullscreen();

    const trimmedInput = usernameOrEmail.trim().toLowerCase();
    if (!trimmedInput || !password) {
      setErrorMsg('Masukkan email / username dan kata sandi terlebih dahulu.');
      return;
    }

    setIsSubmitting(true);
    try {
      let matched = users.find(
        (u) =>
          u.username.toLowerCase() === trimmedInput ||
          (u.email && u.email.toLowerCase() === trimmedInput)
      );

      // Fallback to primary bootstrap admin if email/username matches primary admin
      if (!matched && (trimmedInput === 'alkis' || trimmedInput === PRIMARY_ADMIN_EMAIL)) {
        matched = DEFAULT_USERS[0];
      }

      if (!matched) {
        // Check active student account by NIS
        const matchedStudent = students.find(
          (s) => s.status === 'aktif' && s.nis.trim().toLowerCase() === trimmedInput
        );

        if (matchedStudent) {
          const acc = studentAccounts[matchedStudent.id];
          if (acc?.isCustomPassword && acc?.passwordHash) {
            const enteredHash = await hashPassword(password);
            if (enteredHash !== acc.passwordHash) {
              setErrorMsg('NIS atau kata sandi siswa tidak sesuai.');
              return;
            }
          } else if (password.trim() !== matchedStudent.nis.trim()) {
            setErrorMsg('NIS atau kata sandi awal siswa (gunakan NIS) tidak sesuai.');
            return;
          }

          onLoginSuccess({
            id: `stuacc-${matchedStudent.id}`,
            username: matchedStudent.nis,
            name: matchedStudent.name,
            role: 'siswa',
            studentId: matchedStudent.id,
            assignedClassId: matchedStudent.classId,
            isAdmin: false,
            approvalStatus: 'approved',
            allowedMenus: ['dashboard_siswa'],
            lastLoginAt: new Date().toISOString(),
          });
          return;
        }

        setErrorMsg('Akun tidak ditemukan. Silakan periksa email/username/NIS atau daftar akun baru.');
        return;
      }

      if (matched.approvalStatus === 'pending') {
        setErrorMsg(
          'Akun Anda sedang menunggu persetujuan (ACC) dari Super Admin. Silakan hubungi Super Admin.'
        );
        return;
      }

      if (matched.approvalStatus === 'rejected') {
        setErrorMsg('Permintaan pendaftaran akun ini telah ditolak oleh Super Admin.');
        return;
      }

      if (!isAuthorizedAdmin(matched)) {
        setErrorMsg('Akun ini belum diaktifkan atau belum mendapat ACC dari Super Admin.');
        return;
      }

      const enteredHash = await hashPassword(password);
      const isPrimaryAlkis =
        matched.username.toLowerCase() === 'alkis' ||
        matched.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL;
      const expectedHash = matched.passwordHash || (isPrimaryAlkis ? PRIMARY_ALKIS_DIGEST : '');

      if (!expectedHash || enteredHash !== expectedHash) {
        setErrorMsg('Email/username atau kata sandi tidak sesuai.');
        return;
      }

      onLoginSuccess({
        ...matched,
        isAdmin: true,
        approvalStatus: 'approved',
        email: matched.email || (isPrimaryAlkis ? PRIMARY_ADMIN_EMAIL : undefined),
        lastLoginAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Login error:', err);
      setErrorMsg('Terjadi kesalahan saat memverifikasi kredensial.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    void tryEnterFullscreen();

    const today = getLocalDateStr();
    const localSnapshot = readLocalDailyRegistrations(today);
    setIsSubmitting(true);

    try {
      const remoteCount = await FirestoreService.getDeviceRegistrationCount(
        localSnapshot.deviceId,
        today
      );
      const effectiveCount = Math.max(localSnapshot.count, remoteCount);
      setDeviceQuota({ deviceId: localSnapshot.deviceId, date: today, count: effectiveCount });

      if (effectiveCount >= MAX_REGISTRATIONS_PER_DEVICE_PER_DAY) {
        writeLocalDailyRegistrations(localSnapshot.deviceId, today, effectiveCount);
        setErrorMsg(
          `Batas pendaftaran di perangkat ini sudah mencapai maksimal ${MAX_REGISTRATIONS_PER_DEVICE_PER_DAY} akun per hari. Silakan coba lagi besok atau hubungi Super Admin.`
        );
        return;
      }

      if (regAccountCategory === 'siswa') {
        const cleanNis = regNis.trim();
        const cleanNisn = regNisn.trim();
        const cleanName = regName.trim();
        const cleanParentName = regParentName.trim();
        const cleanParentPhone = regParentPhone.trim();
        const chosenClassId = (
          regClassId === '__custom__' || availableClasses.length === 0
            ? regCustomClass
            : regClassId
        ).trim();

        if (!cleanNis || !cleanName || !chosenClassId || !regPassword) {
          setErrorMsg(
            'Lengkapi NIS, Nama Lengkap, Kelas, dan Kata Sandi untuk mendaftar akun siswa.'
          );
          return;
        }

        if (!/^[a-zA-Z0-9_-]{3,30}$/.test(cleanNis)) {
          setErrorMsg('NIS harus terdiri dari 3–30 karakter huruf/angka tanpa spasi.');
          return;
        }

        if (regPassword.length < 4) {
          setErrorMsg('Kata sandi minimal 4 karakter.');
          return;
        }

        if (regPassword !== regConfirmPassword) {
          setErrorMsg('Konfirmasi kata sandi tidak cocok.');
          return;
        }

        if (users.some((u) => u.username.toLowerCase() === cleanNis.toLowerCase())) {
          setErrorMsg('NIS ini bentrok dengan username admin. Hubungi Super Admin.');
          return;
        }

        const existingStudent = students.find(
          (s) => s.nis.trim().toLowerCase() === cleanNis.toLowerCase()
        );

        if (existingStudent) {
          if (existingStudent.status !== 'aktif') {
            setErrorMsg(
              `Data siswa untuk NIS ${cleanNis} tidak berstatus aktif dan tidak dapat didaftarkan.`
            );
            return;
          }

          if (studentAccounts[existingStudent.id]?.isCustomPassword) {
            setErrorMsg(
              `Akun siswa dengan NIS ${cleanNis} sudah terdaftar. Silakan masuk melalui tab Masuk Akun.`
            );
            return;
          }

          const classMatches =
            existingStudent.classId.trim().toLowerCase() === chosenClassId.toLowerCase();
          const nameMatches =
            existingStudent.name.trim().toLowerCase() === cleanName.toLowerCase();
          const nisnMatches =
            Boolean(cleanNisn) && existingStudent.nisn.trim() === cleanNisn;

          if (!classMatches || (!nameMatches && !nisnMatches)) {
            setErrorMsg(
              'NIS sudah terdaftar di data sekolah, namun Nama Lengkap / Kelas / NISN tidak sesuai dengan data siswa tersebut.'
            );
            return;
          }
        } else if (!cleanParentPhone) {
          setErrorMsg(
            'Masukkan No. WhatsApp Orang Tua / Wali untuk pendaftaran siswa baru.'
          );
          return;
        }

        const passwordHash = await hashPassword(regPassword);
        if (onRegisterStudent) {
          await onRegisterStudent(
            existingStudent
              ? { existingStudent, passwordHash }
              : {
                  newStudentData: {
                    nis: cleanNis,
                    nisn: cleanNisn || cleanNis,
                    name: cleanName,
                    gender: regStudentGender,
                    classId: chosenClassId,
                    parentName: cleanParentName || '-',
                    parentPhone: cleanParentPhone,
                    address: '',
                    status: 'aktif',
                  },
                  passwordHash,
                }
          );
        }

        const nextCount = effectiveCount + 1;
        writeLocalDailyRegistrations(localSnapshot.deviceId, today, nextCount);
        setDeviceQuota({ deviceId: localSnapshot.deviceId, date: today, count: nextCount });
        await FirestoreService.recordDeviceRegistration(
          localSnapshot.deviceId,
          today,
          nextCount,
          'siswa',
          cleanNis
        ).catch(console.warn);

        setRegName('');
        setRegNis('');
        setRegNisn('');
        setRegParentName('');
        setRegParentPhone('');
        setRegPassword('');
        setRegConfirmPassword('');
        setRegClassId(availableClasses[0] || '');
        setRegCustomClass('');
        setAuthMode('login');
        setUsernameOrEmail(cleanNis);
        setSuccessMsg(
          `Akun siswa "${cleanName}" (NIS: ${cleanNis}) berhasil didaftarkan! Silakan masuk menggunakan NIS dan kata sandi Anda.`
        );
        return;
      }

      const cleanName = regName.trim();
      const cleanEmail = regEmail.trim().toLowerCase();
      const derivedUsername = (regUsername.trim() || cleanEmail.split('@')[0] || '')
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '');

      if (!cleanName || !cleanEmail || !regPassword) {
        setErrorMsg('Lengkapi Nama Lengkap, Email, dan Kata Sandi untuk mendaftar.');
        return;
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setErrorMsg('Format alamat email tidak valid.');
        return;
      }

      if (regPassword.length < 4) {
        setErrorMsg('Kata sandi minimal 4 karakter.');
        return;
      }

      if (regPassword !== regConfirmPassword) {
        setErrorMsg('Konfirmasi kata sandi tidak cocok.');
        return;
      }

      if (!derivedUsername) {
        setErrorMsg('Username tidak valid.');
        return;
      }

      const existingByEmail = users.find(
        (u) => u.email && u.email.toLowerCase() === cleanEmail
      );
      if (existingByEmail) {
        if (existingByEmail.approvalStatus === 'pending') {
          setErrorMsg('Email ini sudah didaftarkan dan sedang menunggu ACC Super Admin.');
        } else {
          setErrorMsg('Email ini sudah terdaftar. Silakan langsung masuk melalui tab Masuk.');
        }
        return;
      }

      const existingByUsername = users.find(
        (u) => u.username.toLowerCase() === derivedUsername
      );
      if (existingByUsername) {
        setErrorMsg(
          `Username "@${derivedUsername}" sudah digunakan. Silakan gunakan username lain.`
        );
        return;
      }

      const chosenClassId =
        regRole === 'walas'
          ? (regClassId === '__custom__' || availableClasses.length === 0
              ? regCustomClass
              : regClassId
            ).trim()
          : undefined;

      if (regRole === 'walas' && !chosenClassId) {
        setErrorMsg('Pilih atau masukkan Kelas Binaan untuk pendaftaran Wali Kelas.');
        return;
      }

      const passwordHash = await hashPassword(regPassword);
      const newPendingUser: User = {
        id: sanitizeDocId(`${derivedUsername}-${Date.now()}`, 'usr'),
        username: derivedUsername,
        name: cleanName,
        email: cleanEmail,
        role: regRole,
        assignedClassId: chosenClassId,
        isAdmin: false,
        approvalStatus: 'pending',
        allowedMenus:
          regRole === 'walas' ? DEFAULT_WALAS_MENUS : DEFAULT_REGULAR_ADMIN_MENUS,
        passwordHash,
        createdAt: today,
      };

      if (onRegisterUser) {
        await onRegisterUser(newPendingUser);
      }

      const nextCount = effectiveCount + 1;
      writeLocalDailyRegistrations(localSnapshot.deviceId, today, nextCount);
      setDeviceQuota({ deviceId: localSnapshot.deviceId, date: today, count: nextCount });
      await FirestoreService.recordDeviceRegistration(
        localSnapshot.deviceId,
        today,
        nextCount,
        regRole,
        cleanEmail
      ).catch(console.warn);

      setRegName('');
      setRegEmail('');
      setRegUsername('');
      setRegPassword('');
      setRegConfirmPassword('');
      setRegRole('guru');
      setRegClassId(availableClasses[0] || '');
      setRegCustomClass('');
      setAuthMode('login');
      setUsernameOrEmail(cleanEmail);
      setSuccessMsg(
        `Pendaftaran akun atas nama "${cleanName}" berhasil dikirim! Mohon tunggu persetujuan (ACC) dari Super Admin sebelum masuk.`
      );
    } catch (err) {
      console.error('Register error:', err);
      setErrorMsg('Gagal mengirim pendaftaran akun. Silakan coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!onGoogleAdminLogin) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    void tryEnterFullscreen();
    setIsGoogleLoading(true);
    try {
      const res = await onGoogleAdminLogin();
      if (!res || !res.email) {
        setErrorMsg('Login Google dibatalkan atau email tidak ditemukan.');
        return;
      }

      const normalizedEmail = res.email.trim().toLowerCase();
      let matchedUser = users.find(
        (u) => u.email && u.email.toLowerCase() === normalizedEmail
      );

      if (!matchedUser && normalizedEmail === PRIMARY_ADMIN_EMAIL) {
        matchedUser =
          users.find((u) => u.username.toLowerCase() === 'alkis') || DEFAULT_USERS[0];
      }

      if (!matchedUser) {
        setErrorMsg(
          `Email (${res.email}) belum terdaftar. Silakan daftar akun terlebih dahulu pada tab Daftar Akun untuk mendapat ACC Super Admin.`
        );
        return;
      }

      if (matchedUser.approvalStatus === 'pending') {
        setErrorMsg(
          `Akun dengan email ${res.email} masih menunggu persetujuan (ACC) dari Super Admin.`
        );
        return;
      }

      if (matchedUser.approvalStatus === 'rejected') {
        setErrorMsg('Permintaan pendaftaran akun ini telah ditolak oleh Super Admin.');
        return;
      }

      if (!isAuthorizedAdmin(matchedUser)) {
        setErrorMsg(`Akun ${res.email} belum diaktifkan oleh Super Admin.`);
        return;
      }

      onLoginSuccess(
        {
          ...matchedUser,
          email: res.email,
          isAdmin: true,
          approvalStatus: 'approved',
          lastLoginAt: new Date().toISOString(),
        },
        res.accessToken || undefined
      );
    } catch (err) {
      console.error('Google Admin login error:', err);
      setErrorMsg('Gagal melakukan verifikasi akun Google. Pastikan popup browser diizinkan.');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-4 bg-gradient-to-br from-slate-950 via-emerald-950 to-slate-900 relative overflow-hidden">
      {/* Subtle Decorative Rings */}
      <div className="absolute -left-24 -top-24 w-96 h-96 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />
      <div className="absolute -right-24 -bottom-24 w-96 h-96 rounded-full bg-amber-400/10 blur-3xl pointer-events-none" />

      {/* Top-right Fullscreen Button */}
      <button
        type="button"
        onClick={handleToggleFullscreen}
        title={isFullscreen ? 'Keluar Layar Penuh' : 'Mode Layar Penuh'}
        className="fixed top-4 right-4 z-20 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-semibold backdrop-blur-sm transition cursor-pointer"
      >
        {isFullscreen ? (
          <Minimize2 className="w-4 h-4 text-amber-300" />
        ) : (
          <Maximize2 className="w-4 h-4 text-amber-300" />
        )}
        <span>{isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen'}</span>
      </button>

      <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200/90 overflow-hidden">
        {/* School Identity Header */}
        <div className="bg-gradient-to-br from-emerald-800 via-emerald-900 to-teal-950 p-6 text-white text-center relative overflow-hidden">
          <div className="absolute -right-8 -top-8 w-32 h-32 rounded-full border-8 border-emerald-500/20 pointer-events-none" />

          <div className="flex justify-center mb-3">
            <SchoolLogo size="lg" />
          </div>

          <p className="text-[10px] font-bold tracking-widest uppercase text-emerald-200">
            {yayasanName}
          </p>
          <h1 className="text-xl font-extrabold uppercase tracking-wide text-white mt-0.5">
            {schoolName}
          </h1>

          <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold text-white">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
            <span>Portal Presensi Digital Terintegrasi</span>
          </div>
        </div>

        {/* Auth Mode Switcher */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setErrorMsg(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                authMode === 'login'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Masuk Akun</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                authMode === 'register'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Daftar Akun</span>
            </button>
          </div>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-4">
          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-start gap-2">
              <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {authMode === 'login' ? (
            <>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Email / Username Admin atau NIS Siswa
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      autoComplete="username"
                      value={usernameOrEmail}
                      onChange={(e) => setUsernameOrEmail(e.target.value)}
                      placeholder="Masukkan email, username, atau NIS siswa..."
                      className="w-full pl-10 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi..."
                      className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                      aria-label="Tampilkan kata sandi"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80">
                  Siswa aktif dapat langsung masuk menggunakan <b>NIS</b> sebagai username dan kata sandi awal.
                </p>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl font-bold text-sm shadow-md shadow-emerald-700/20 transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>{isSubmitting ? 'Memverifikasi...' : 'Masuk Portal'}</span>
                </button>
              </form>

              {onGoogleAdminLogin && (
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="text-center text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Atau Masuk dengan Email Google
                  </div>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isGoogleLoading}
                    className="w-full py-2.5 px-4 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>
                      {isGoogleLoading ? 'Menghubungkan Google...' : 'Masuk dengan Email Google'}
                    </span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-3">
              {/* Per-Device Daily Quota Status */}
              <div
                className={`p-2.5 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                  isDeviceQuotaReached
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isDeviceQuotaReached ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  />
                  <span>
                    {isDeviceQuotaReached
                      ? 'Batas pendaftaran harian perangkat ini habis (3/3 akun hari ini).'
                      : `Batas pendaftaran perangkat ini: ${deviceQuota.count}/${MAX_REGISTRATIONS_PER_DEVICE_PER_DAY} akun hari ini`}
                  </span>
                </div>
                <span className="font-mono font-bold shrink-0">
                  Sisa: {remainingDeviceQuota}
                </span>
              </div>

              {/* Account Category Switcher: Staff vs Siswa */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Jenis Akun yang Didaftarkan
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setRegAccountCategory('staff');
                      setErrorMsg(null);
                    }}
                    className={`py-2 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      regAccountCategory === 'staff'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Guru / Walas / Staf</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegAccountCategory('siswa');
                      setErrorMsg(null);
                    }}
                    className={`py-2 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      regAccountCategory === 'siswa'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <GraduationCap className="w-3.5 h-3.5" />
                    <span>Siswa / Santri</span>
                  </button>
                </div>
              </div>

              {regAccountCategory === 'siswa' ? (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        NIS (Username Login) *
                      </label>
                      <input
                        type="text"
                        value={regNis}
                        onChange={(e) => setRegNis(e.target.value)}
                        placeholder="Contoh: 242510119"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        NISN (Opsional)
                      </label>
                      <input
                        type="text"
                        value={regNisn}
                        onChange={(e) => setRegNisn(e.target.value)}
                        placeholder="Nomor NISN..."
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nama Lengkap Siswa *
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Contoh: Muhammad Ihsan Pratama"
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Kelas / Rombel *
                      </label>
                      {availableClasses.length > 0 ? (
                        <div className="space-y-1.5">
                          <select
                            value={regClassId}
                            onChange={(e) => setRegClassId(e.target.value)}
                            className="w-full px-2.5 py-2 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            required
                          >
                            <option value="">-- Pilih Kelas --</option>
                            {availableClasses.map((cls) => (
                              <option key={cls} value={cls}>
                                Kelas {cls}
                              </option>
                            ))}
                            <option value="__custom__">Ketik Kelas Lain...</option>
                          </select>
                          {regClassId === '__custom__' && (
                            <input
                              type="text"
                              value={regCustomClass}
                              onChange={(e) => setRegCustomClass(e.target.value)}
                              placeholder="Contoh: X 1"
                              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                              required
                            />
                          )}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={regCustomClass}
                          onChange={(e) => setRegCustomClass(e.target.value)}
                          placeholder="Contoh: X 1"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                          required
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Jenis Kelamin *
                      </label>
                      <select
                        value={regStudentGender}
                        onChange={(e) => setRegStudentGender(e.target.value as 'L' | 'P')}
                        className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="L">Laki-laki (Ikhwan)</option>
                        <option value="P">Perempuan (Akhwat)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Nama Wali / Ortu
                      </label>
                      <input
                        type="text"
                        value={regParentName}
                        onChange={(e) => setRegParentName(e.target.value)}
                        placeholder="Nama orang tua..."
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        No. WhatsApp Wali
                      </label>
                      <input
                        type="text"
                        value={regParentPhone}
                        onChange={(e) => setRegParentPhone(e.target.value)}
                        placeholder="081234567890"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nama Lengkap &amp; Gelar *
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Contoh: Ust. Ahmad Fauzi, S.Pd"
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Email Aktif *
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="nama@guru.sma.belajar.id"
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Username (Opsional)
                      </label>
                      <input
                        type="text"
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        placeholder="otomatis dari email"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Peran Diajukan
                      </label>
                      <select
                        value={regRole}
                        onChange={(e) => setRegRole(e.target.value as UserRole)}
                        className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="walas">Wali Kelas (Walas)</option>
                        <option value="guru">Guru Piket</option>
                        <option value="staf_tu">Staf Tata Usaha</option>
                      </select>
                    </div>
                  </div>

                  {regRole === 'walas' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Kelas Binaan (Khusus Wali Kelas) *
                      </label>
                      {availableClasses.length > 0 ? (
                        <div className="space-y-1.5">
                          <select
                            value={regClassId}
                            onChange={(e) => setRegClassId(e.target.value)}
                            className="w-full px-3 py-2 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          >
                            <option value="">-- Pilih Kelas Binaan --</option>
                            {availableClasses.map((cls) => (
                              <option key={cls} value={cls}>
                                Kelas {cls}
                              </option>
                            ))}
                            <option value="__custom__">Ketik Nama Kelas Lain...</option>
                          </select>
                          {regClassId === '__custom__' && (
                            <input
                              type="text"
                              value={regCustomClass}
                              onChange={(e) => setRegCustomClass(e.target.value)}
                              placeholder="Contoh: XII 1"
                              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                            />
                          )}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={regCustomClass}
                          onChange={(e) => setRegCustomClass(e.target.value)}
                          placeholder="Contoh: XII 1"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                        />
                      )}
                    </div>
                  )}
                </>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kata Sandi *
                  </label>
                  <div className="relative">
                    <input
                      type={showRegPassword ? 'text' : 'password'}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Min. 4 karakter"
                      minLength={4}
                      className="w-full pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword((p) => !p)}
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showRegPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Ulangi Sandi *
                  </label>
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="Ketik ulang..."
                    minLength={4}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                {regAccountCategory === 'siswa'
                  ? 'Akun siswa langsung aktif dan dapat masuk memakai NIS serta kata sandi baru untuk membuka Dashboard Siswa. Maksimal 3 pendaftaran akun per perangkat setiap hari.'
                  : 'Pendaftaran akun guru/walas/staf akan diperiksa dan di-ACC oleh Super Admin sebelum digunakan. Maksimal 3 pendaftaran akun per perangkat setiap hari.'}
              </p>

              <button
                type="submit"
                disabled={isSubmitting || isDeviceQuotaReached}
                className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold text-xs shadow-md shadow-emerald-700/20 transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>
                  {isDeviceQuotaReached
                    ? 'Batas Harian Perangkat Tercapai (3/3)'
                    : isSubmitting
                    ? 'Memproses Pendaftaran...'
                    : regAccountCategory === 'siswa'
                    ? 'Daftar Akun Siswa'
                    : 'Daftar Akun (Menunggu ACC)'}
                </span>
              </button>
            </form>
          )}

          {/* Sync Status Notice */}
          <div className="pt-2 flex items-center justify-center gap-2 text-[11px] text-slate-500">
            <Database className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              {isDbSyncing
                ? 'Menyinkronkan akun dengan Cloud Database...'
                : 'Database bersama aktif & tersinkron otomatis'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
