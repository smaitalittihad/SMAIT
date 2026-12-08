import React, { useState, useMemo, useEffect } from 'react';
import {
  AdminPresenceAlert,
  AttendanceRecord,
  Student,
  Teacher,
  User,
  UserRole,
} from '../../types';
import { hashPassword, sanitizeDocId } from '../../services/crypto';
import {
  ALL_SIDEBAR_MENU_META,
  DEFAULT_SIDEBAR_MENU_ORDER,
  TOGGLEABLE_ADMIN_MENUS,
  DEFAULT_REGULAR_ADMIN_MENUS,
  DEFAULT_WALAS_MENUS,
  getUserAllowedMenus,
  mergeWithDefaultMenuOrder,
} from '../../utils/permissions';
import { getUserPresenceSummary } from '../../utils/presence';
import {
  ShieldCheck,
  UserPlus,
  Trash2,
  Key,
  RotateCcw,
  User as UserIcon,
  Lock,
  CheckCircle,
  Cloud,
  Layers,
  SlidersHorizontal,
  CheckSquare,
  Square,
  UserCheck,
  XCircle,
  Clock,
  Bell,
  SplitSquareHorizontal,
  MonitorSmartphone,
  LogOut,
  CheckCheck,
  Activity,
  Edit3,
  ArrowLeftRight,
  PlusSquare,
  AlertOctagon,
  Volume2,
  VolumeX,
  BellOff,
  Radio,
  PauseCircle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  GripVertical,
} from 'lucide-react';

export function isUserCurrentlyOnline(
  user: User,
  currentUserId: string,
  nowMs: number = Date.now()
): boolean {
  return getUserPresenceSummary(user, currentUserId, nowMs).isOnline;
}

interface UserManagementProps {
  users: User[];
  students: Student[];
  teachers?: Teacher[];
  availableClasses?: string[];
  attendanceRecords: AttendanceRecord[];
  currentUser: User;
  presenceAlerts?: AdminPresenceAlert[];
  proctorSoundEnabled?: boolean;
  adminNotificationsEnabled?: boolean;
  activityRecordingEnabled?: boolean;
  onToggleProctorSound?: () => void;
  onToggleAdminNotifications?: () => void;
  onToggleActivityRecording?: () => void;
  onMarkAlertsRead?: () => void;
  onClearAlerts?: () => void;
  onAddUser: (u: User) => Promise<void> | void;
  onUpdateUser: (id: string, u: Partial<User>) => Promise<void> | void;
  onDeleteUser: (id: string) => Promise<void> | void;
  onApproveTeacherAdmin?: (teacherId: string, approve: boolean) => Promise<void> | void;
  onDeleteStudentsByClass: (classId: string) => Promise<void> | void;
  onClearAllStudents: () => Promise<void> | void;
  onResetSystemData: () => Promise<void> | void;
  onClearAttendance?: () => Promise<void> | void;
  menuOrder?: string[];
  onSaveMenuOrder?: (nextOrder: string[]) => Promise<void> | void;
}

export function UserManagement({
  users,
  students,
  teachers = [],
  availableClasses = [],
  attendanceRecords,
  currentUser,
  presenceAlerts = [],
  proctorSoundEnabled = true,
  adminNotificationsEnabled = true,
  activityRecordingEnabled = true,
  onToggleProctorSound,
  onToggleAdminNotifications,
  onToggleActivityRecording,
  onMarkAlertsRead,
  onClearAlerts,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  onApproveTeacherAdmin,
  onDeleteStudentsByClass,
  onClearAllStudents,
  onResetSystemData,
  onClearAttendance,
  menuOrder,
  onSaveMenuOrder,
}: UserManagementProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('super_admin');
  const [newAssignedClassId, setNewAssignedClassId] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [allowAdminLogin, setAllowAdminLogin] = useState(true);
  const [newAllowedMenus, setNewAllowedMenus] = useState<string[]>(DEFAULT_REGULAR_ADMIN_MENUS);
  const [isSaving, setIsSaving] = useState(false);
  const [selectedClassToReduce, setSelectedClassToReduce] = useState('');

  const [passwordEditUserId, setPasswordEditUserId] = useState<string | null>(null);
  const [updatedPassword, setUpdatedPassword] = useState('');
  const [isEditingTopProfile, setIsEditingTopProfile] = useState(false);
  const [profileEditUserId, setProfileEditUserId] = useState<string | null>(null);
  const [editingProfileName, setEditingProfileName] = useState('');
  const [editingProfileEmail, setEditingProfileEmail] = useState('');
  const [menuEditUserId, setMenuEditUserId] = useState<string | null>(null);
  const [editingMenus, setEditingMenus] = useState<string[]>(DEFAULT_REGULAR_ADMIN_MENUS);
  const [editingAssignedClassId, setEditingAssignedClassId] = useState<string>('');
  const [pendingMenusMap, setPendingMenusMap] = useState<Record<string, string[]>>({});
  const [pendingClassMap, setPendingClassMap] = useState<Record<string, string>>({});
  const [userFilterMode, setUserFilterMode] = useState<'all' | 'online' | 'warning'>('all');
  const [alertFilterMode, setAlertFilterMode] = useState<'all' | 'tab' | 'browser' | 'warning'>('all');
  const [selectedAlertUserId, setSelectedAlertUserId] = useState<string>('all');
  const [confirmClearLog, setConfirmClearLog] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [menuOrderGroupFilter, setMenuOrderGroupFilter] = useState<
    'all' | 'Admin' | 'Guru' | 'Super Admin' | 'Siswa'
  >('all');
  const [draggedOrderMenuId, setDraggedOrderMenuId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const pendingUsers = useMemo(
    () => users.filter((u) => u.approvalStatus === 'pending'),
    [users]
  );

  const pendingTeacherAdmins = useMemo(
    () => teachers.filter((t) => t.adminApprovalStatus === 'pending'),
    [teachers]
  );

  const registeredUsers = useMemo(
    () => users.filter((u) => u.approvalStatus !== 'pending'),
    [users]
  );

  const presenceByUserId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getUserPresenceSummary>>();
    registeredUsers.forEach((u) => {
      map.set(u.id, getUserPresenceSummary(u, currentUser.id, nowMs));
    });
    return map;
  }, [registeredUsers, currentUser.id, nowMs]);

  const onlineUsers = useMemo(
    () => registeredUsers.filter((u) => presenceByUserId.get(u.id)?.isOnline),
    [registeredUsers, presenceByUserId]
  );

  const inactiveUsersCount = registeredUsers.length - onlineUsers.length;
  const splitScreenUsers = useMemo(
    () =>
      registeredUsers.filter(
        (u) => u.role !== 'super_admin' && presenceByUserId.get(u.id)?.isSplitScreen
      ),
    [registeredUsers, presenceByUserId]
  );
  const multiLoginUsers = useMemo(
    () =>
      registeredUsers.filter(
        (u) => u.role !== 'super_admin' && presenceByUserId.get(u.id)?.isMultiLogin
      ),
    [registeredUsers, presenceByUserId]
  );
  const warningUsers = useMemo(
    () =>
      registeredUsers.filter((u) => {
        if (u.role === 'super_admin') return false;
        const p = presenceByUserId.get(u.id);
        return Boolean(p?.isSplitScreen || p?.isMultiLogin);
      }),
    [registeredUsers, presenceByUserId]
  );
  const monitoredAlerts = useMemo(
    () => presenceAlerts.filter((a) => a.userRole !== 'super_admin' && a.userRole !== 'siswa'),
    [presenceAlerts]
  );
  const alertAdminOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; role: string }>();
    registeredUsers.forEach((u) => {
      if (u.role !== 'super_admin' && u.role !== 'siswa') {
        map.set(u.id, {
          id: u.id,
          name: u.name,
          role: u.role === 'walas' ? `Walas${u.assignedClassId ? ` ${u.assignedClassId}` : ''}` : u.role.replace('_', ' '),
        });
      }
    });
    monitoredAlerts.forEach((a) => {
      if (!map.has(a.userId)) {
        map.set(a.userId, {
          id: a.userId,
          name: a.userName,
          role: a.userRole.replace('_', ' '),
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [registeredUsers, monitoredAlerts]);
  const unreadAlertsCount = useMemo(
    () => monitoredAlerts.filter((a) => !a.isRead).length,
    [monitoredAlerts]
  );
  const filteredAlerts = useMemo(() => {
    const byAdmin =
      selectedAlertUserId === 'all'
        ? monitoredAlerts
        : monitoredAlerts.filter((a) => a.userId === selectedAlertUserId);

    if (alertFilterMode === 'tab') {
      return byAdmin.filter(
        (a) =>
          a.type === 'pindah_tab' ||
          a.type === 'buat_tab_baru' ||
          a.type === 'keluar_browser' ||
          a.type === 'keluar_aplikasi'
      );
    }
    if (alertFilterMode === 'browser') {
      return byAdmin.filter(
        (a) =>
          a.type === 'keluar_browser' ||
          a.type === 'keluar_aplikasi' ||
          a.type === 'buat_tab_baru' ||
          a.type === 'kembali_aktif' ||
          a.type === 'logout'
      );
    }
    if (alertFilterMode === 'warning') {
      return byAdmin.filter(
        (a) =>
          a.type === 'membagi_layar' ||
          a.type === 'login_ganda' ||
          a.type === 'buat_tab_baru' ||
          a.type === 'keluar_aplikasi'
      );
    }
    return byAdmin;
  }, [monitoredAlerts, alertFilterMode, selectedAlertUserId]);

  const latestTabEventByUserId = useMemo(() => {
    const map = new Map<string, AdminPresenceAlert>();
    monitoredAlerts.forEach((a) => {
      if (
        (a.type === 'pindah_tab' ||
          a.type === 'buat_tab_baru' ||
          a.type === 'keluar_browser' ||
          a.type === 'keluar_aplikasi') &&
        !map.has(a.userId)
      ) {
        map.set(a.userId, a);
      }
    });
    return map;
  }, [monitoredAlerts]);

  const violationCountByUserId = useMemo(() => {
    const map = new Map<string, number>();
    monitoredAlerts.forEach((a) => {
      if (
        a.type === 'buat_tab_baru' ||
        a.type === 'keluar_aplikasi' ||
        a.type === 'keluar_browser' ||
        a.type === 'membagi_layar' ||
        a.type === 'login_ganda'
      ) {
        map.set(a.userId, (map.get(a.userId) || 0) + 1);
      }
    });
    return map;
  }, [monitoredAlerts]);

  const displayedRegisteredUsers = useMemo(() => {
    if (userFilterMode === 'online') return onlineUsers;
    if (userFilterMode === 'warning') return warningUsers;
    return [...registeredUsers].sort((a, b) => {
      const aOnline = presenceByUserId.get(a.id)?.isOnline ?? false;
      const bOnline = presenceByUserId.get(b.id)?.isOnline ?? false;
      if (aOnline !== bOnline) return aOnline ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [registeredUsers, onlineUsers, warningUsers, userFilterMode, presenceByUserId]);

  const classes = useMemo(() => {
    const set = new Set<string>(availableClasses.filter(Boolean));
    students.forEach((s) => {
      if (s.classId) set.add(s.classId);
    });
    return Array.from(set).sort();
  }, [students, availableClasses]);

  const showNotice = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim() || !newName.trim() || !newPassword.trim()) return;

    const cleanUsername = newUsername.trim().toLowerCase();
    if (users.some((u) => u.username.toLowerCase() === cleanUsername)) {
      alert(`Username "@${cleanUsername}" sudah digunakan. Gunakan username lain.`);
      return;
    }

    if (newRole === 'walas' && !newAssignedClassId.trim()) {
      alert('Pilih Kelas Binaan untuk akun Wali Kelas (Walas).');
      return;
    }

    setIsSaving(true);
    try {
      const passwordHash = await hashPassword(newPassword);
      const userObj: User = {
        id: sanitizeDocId(`${cleanUsername}-${Date.now()}`, 'usr'),
        username: cleanUsername,
        name: newName.trim(),
        role: newRole,
        assignedClassId: newRole === 'walas' ? newAssignedClassId.trim() : undefined,
        isAdmin: newRole === 'super_admin' ? true : allowAdminLogin,
        allowedMenus: newRole === 'super_admin' ? undefined : newAllowedMenus,
        passwordHash,
        email: newEmail.trim() || undefined,
        createdAt: new Date().toISOString().split('T')[0],
      };

      await onAddUser(userObj);
      setNewUsername('');
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('super_admin');
      setNewAssignedClassId('');
      setAllowAdminLogin(true);
      setNewAllowedMenus(DEFAULT_REGULAR_ADMIN_MENUS);
      setIsAddOpen(false);
      showNotice(`Akun @${cleanUsername} berhasil ditambahkan dan disinkronkan ke Cloud Database.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveNewPassword = async (userId: string) => {
    if (!updatedPassword.trim()) return;
    setIsSaving(true);
    try {
      const passwordHash = await hashPassword(updatedPassword);
      await onUpdateUser(userId, { passwordHash });
      setPasswordEditUserId(null);
      setUpdatedPassword('');
      showNotice('Kata sandi admin berhasil diperbarui di database bersama.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveProfile = async (u: User) => {
    const cleanName = editingProfileName.trim();
    if (!cleanName) return;
    setIsSaving(true);
    try {
      const cleanEmail = editingProfileEmail.trim();
      await onUpdateUser(u.id, {
        name: cleanName,
        email: cleanEmail || undefined,
      });
      setProfileEditUserId(null);
      setIsEditingTopProfile(false);
      showNotice(`Nama akun berhasil diubah menjadi "${cleanName}".`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleAdminLogin = async (u: User) => {
    if (u.id === currentUser.id) return;
    const nextAdmin = !(u.isAdmin === true || u.role === 'super_admin');
    await onUpdateUser(u.id, {
      isAdmin: nextAdmin,
      role: u.role,
    });
    showNotice(
      nextAdmin
        ? `Akses login Admin untuk @${u.username} diaktifkan.`
        : `Akses login Admin untuk @${u.username} dinonaktifkan.`
    );
  };

  const toggleMenuInList = (list: string[], menuId: string): string[] => {
    return list.includes(menuId) ? list.filter((id) => id !== menuId) : [...list, menuId];
  };

  const handleSaveUserMenus = async (u: User) => {
    const finalMenus = editingMenus;
    setIsSaving(true);
    try {
      await onUpdateUser(u.id, {
        allowedMenus: finalMenus,
        assignedClassId:
          u.role === 'walas' ? editingAssignedClassId.trim() || u.assignedClassId : u.assignedClassId,
      });
      setMenuEditUserId(null);
      showNotice(
        finalMenus.length === 0
          ? `Semua menu untuk @${u.username} berhasil dinonaktifkan.`
          : `Hak akses menu untuk @${u.username} berhasil diperbarui.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleApproveUser = async (u: User) => {
    const defaultMenusForUser =
      u.role === 'walas' ? DEFAULT_WALAS_MENUS : DEFAULT_REGULAR_ADMIN_MENUS;
    const chosenMenus = pendingMenusMap[u.id] || u.allowedMenus || defaultMenusForUser;
    const finalMenus = chosenMenus;
    const chosenClassId = (pendingClassMap[u.id] ?? u.assignedClassId ?? '').trim();
    setIsSaving(true);
    try {
      await onUpdateUser(u.id, {
        isAdmin: true,
        approvalStatus: 'approved',
        allowedMenus: finalMenus,
        assignedClassId: chosenClassId || undefined,
      });
      showNotice(`Akun ${u.name} (${u.email || '@' + u.username}) berhasil di-ACC dan kini aktif.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRejectUser = async (u: User) => {
    if (!window.confirm(`Tolak permintaan pendaftaran akun "${u.name}" (${u.email || u.username})?`)) {
      return;
    }
    setIsSaving(true);
    try {
      await onUpdateUser(u.id, {
        isAdmin: false,
        approvalStatus: 'rejected',
      });
      showNotice(`Permintaan akun ${u.name} telah ditolak.`);
    } finally {
      setIsSaving(false);
    }
  };

  const adminCount = users.filter((u) => u.role === 'super_admin' || (u.isAdmin && u.approvalStatus !== 'pending' && u.approvalStatus !== 'rejected')).length;

  if (!isSuperAdmin) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm text-center space-y-2">
        <ShieldCheck className="w-10 h-10 mx-auto text-slate-300" />
        <h2 className="text-lg font-bold text-slate-900">Akses Khusus Super Admin</h2>
        <p className="text-xs text-slate-500">
          Menu Pengaturan &amp; Kelola Admin hanya tersedia untuk Super Admin.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
            Menu Kontrol Admin &amp; Pengawasan Sesi
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-1">
            Kontrol Admin &amp; Manajemen Akun
          </h2>
          <p className="text-slate-500 text-xs mt-0.5">
            Pantau pengguna aktif di browser ({onlineUsers.length} aktif dari {adminCount} admin) serta notifikasi membagi layar, keluar browser, dan login di 2 tempat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (isEditingTopProfile) {
                setIsEditingTopProfile(false);
              } else {
                setProfileEditUserId(null);
                setIsEditingTopProfile(true);
                setEditingProfileName(currentUser.name);
                setEditingProfileEmail(currentUser.email || '');
              }
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 font-bold text-xs rounded-xl transition cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5 text-emerald-700" />
            <span>Ubah Nama Super Admin</span>
          </button>

          <button
            onClick={() => setIsAddOpen(!isAddOpen)}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Tambah Admin / Petugas</span>
          </button>
        </div>
      </div>

      {isEditingTopProfile && (
        <div className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-emerald-950 uppercase tracking-wider">
                Ubah Nama Super Admin ({currentUser.name})
              </h3>
              <p className="text-[11px] text-emerald-800">
                Perubahan nama langsung tampil di navbar, catatan pengumuman, dan sinkron ke database.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={editingProfileName}
              onChange={(e) => setEditingProfileName(e.target.value)}
              placeholder="Nama Lengkap Super Admin..."
              className="px-3 py-2 bg-white border border-emerald-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="email"
              value={editingProfileEmail}
              onChange={(e) => setEditingProfileEmail(e.target.value)}
              placeholder="Email (opsional)..."
              className="px-3 py-2 bg-white border border-emerald-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-emerald-500"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSaving || !editingProfileName.trim()}
                onClick={() => handleSaveProfile(currentUser)}
                className="flex-1 py-2 px-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                {isSaving ? 'Menyimpan...' : 'Simpan Nama'}
              </button>
              <button
                type="button"
                onClick={() => setIsEditingTopProfile(false)}
                className="py-2 px-3 bg-white border border-slate-200 text-slate-600 text-xs font-semibold rounded-xl cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {feedbackMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Pending Account Approvals Queue */}
      {(pendingUsers.length > 0 || pendingTeacherAdmins.length > 0) && (
        <div className="bg-amber-50/70 p-5 rounded-2xl border-2 border-amber-300 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-amber-500 text-white">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-amber-950 text-sm">
                  Permintaan Pendaftaran &amp; Ajuan Admin ({pendingUsers.length + pendingTeacherAdmins.length} Menunggu ACC)
                </h3>
                <p className="text-xs text-amber-800">
                  Pilih menu yang boleh diakses lalu klik <b>ACC / Setujui</b> agar pengguna/guru dapat masuk ke Menu Admin.
                </p>
              </div>
            </div>
          </div>

          {pendingTeacherAdmins.length > 0 && onApproveTeacherAdmin && (
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-900">
                Ajuan Guru (Akun No Badge) Menjadi Admin ({pendingTeacherAdmins.length})
              </p>
              {pendingTeacherAdmins.map((pt) => (
                <div
                  key={pt.id}
                  className="bg-white p-3.5 rounded-xl border border-amber-200 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-bold text-slate-900 text-sm">{pt.name}</h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 font-mono">
                        Badge: {pt.badgeNumber}
                      </span>
                      {pt.assignedClassId && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800">
                          Walas {pt.assignedClassId}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {(pt.subjects || []).length > 0
                        ? `Mapel: ${pt.subjects!.join(', ')}`
                        : 'Akun Guru Terpadu'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={async () => {
                        await onApproveTeacherAdmin(pt.id, true);
                        showNotice(`${pt.name} berhasil di-ACC menjadi Admin (akun No Badge terpadu).`);
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>ACC Jadi Admin</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={async () => {
                        await onApproveTeacherAdmin(pt.id, false);
                        showNotice(`Ajuan Admin ${pt.name} ditolak.`);
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl transition cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Tolak</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-3">
            {pendingUsers.map((pu) => {
              const defaultMenusForPending =
                pu.role === 'walas' ? DEFAULT_WALAS_MENUS : DEFAULT_REGULAR_ADMIN_MENUS;
              const selectedMenus = pendingMenusMap[pu.id] || pu.allowedMenus || defaultMenusForPending;
              const selectedPendingClass = pendingClassMap[pu.id] ?? pu.assignedClassId ?? '';
              return (
                <div
                  key={pu.id}
                  className="bg-white p-4 rounded-xl border border-amber-200 space-y-3 shadow-2xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold text-slate-900 text-sm">{pu.name}</h4>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 uppercase">
                          Menunggu ACC
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                          {pu.role === 'walas' ? 'Wali Kelas (Walas)' : pu.role.replace('_', ' ')}
                        </span>
                        {pu.assignedClassId && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800">
                            Kelas {pu.assignedClassId}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 font-mono mt-0.5">
                        {pu.email || '-'} • @{pu.username} {pu.createdAt ? `• Daftar ${pu.createdAt}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleApproveUser(pu)}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>ACC / Setujui</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleRejectUser(pu)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Tolak</span>
                      </button>
                    </div>
                  </div>

                  {pu.role === 'walas' && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                      <label className="text-[11px] font-bold text-slate-600">
                        Kelas Binaan Walas:
                      </label>
                      <select
                        value={selectedPendingClass}
                        onChange={(e) =>
                          setPendingClassMap((prev) => ({ ...prev, [pu.id]: e.target.value }))
                        }
                        className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                      >
                        <option value="">-- Pilih Kelas --</option>
                        {classes.map((cls) => (
                          <option key={cls} value={cls}>
                            Kelas {cls}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Quick menu checkboxes for this pending registrant */}
                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-[11px] font-bold text-slate-600 mb-2">
                      Ceklis Menu yang Diizinkan Saat ACC:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {TOGGLEABLE_ADMIN_MENUS.map((menu) => {
                        const checked = selectedMenus.includes(menu.id);
                        return (
                          <button
                            key={menu.id}
                            type="button"
                            onClick={() =>
                              setPendingMenusMap((prev) => ({
                                ...prev,
                                [pu.id]: toggleMenuInList(selectedMenus, menu.id),
                              }))
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                              checked
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                : 'bg-slate-50 border-slate-200 text-slate-500'
                            }`}
                          >
                            {checked ? (
                              <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Square className="w-3.5 h-3.5 text-slate-300" />
                            )}
                            <span>{menu.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add User Form Drawer */}
      {isAddOpen && (
        <div className="bg-emerald-50/60 p-5 rounded-2xl border border-emerald-200 shadow-inner animate-fade-in">
          <h3 className="font-bold text-emerald-950 text-sm mb-3">
            Form Tambah Akun Baru (Tersinkron ke Database)
          </h3>
          <form onSubmit={handleAddSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Lengkap & Gelar *
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Contoh: Ust. Ridwan, S.Pd.I"
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Username Login *
              </label>
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="admin_tu"
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kata Sandi Login *
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 6 karakter..."
                minLength={4}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email (Opsional)
              </label>
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="admin@alittihad.sch.id"
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Peran / Level
              </label>
              <select
                value={newRole}
                onChange={(e) => {
                  const selected = e.target.value as UserRole;
                  setNewRole(selected);
                  if (selected === 'walas') {
                    setNewAllowedMenus(DEFAULT_WALAS_MENUS);
                    if (!newAssignedClassId && classes[0]) {
                      setNewAssignedClassId(classes[0]);
                    }
                  } else if (selected !== 'super_admin') {
                    setNewAllowedMenus(DEFAULT_REGULAR_ADMIN_MENUS);
                  }
                }}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-emerald-500"
              >
                <option value="super_admin">Super Admin (Akses Penuh)</option>
                <option value="walas">Admin Wali Kelas (Walas)</option>
                <option value="staf_tu">Admin Staf Tata Usaha (TU)</option>
                <option value="guru">Admin Guru Piket</option>
              </select>
            </div>

            {newRole === 'walas' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kelas Binaan (Walas) *
                </label>
                {classes.length > 0 ? (
                  <select
                    value={newAssignedClassId}
                    onChange={(e) => setNewAssignedClassId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-bold text-emerald-950 focus:ring-2 focus:ring-emerald-500"
                    required
                  >
                    <option value="">-- Pilih Kelas --</option>
                    {classes.map((cls) => (
                      <option key={cls} value={cls}>
                        Kelas {cls}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={newAssignedClassId}
                    onChange={(e) => setNewAssignedClassId(e.target.value)}
                    placeholder="Contoh: XII 1"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                )}
              </div>
            )}

            <div className="flex flex-col justify-end gap-2">
              {newRole !== 'super_admin' && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowAdminLogin}
                    onChange={(e) => setAllowAdminLogin(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <span>Izinkan Login Portal Admin</span>
                </label>
              )}

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="w-full py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan ke Database'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-3 py-2 border border-slate-200 bg-white text-slate-600 rounded-xl text-xs font-medium"
                >
                  Batal
                </button>
              </div>
            </div>

            {newRole !== 'super_admin' && (
              <div className="md:col-span-3 p-3.5 bg-white rounded-xl border border-emerald-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Ceklis Menu yang Dapat Diakses Admin Ini
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Kelola Siswa, Sinkronisasi Pusat &amp; Pengaturan Admin tetap khusus Super Admin.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setNewAllowedMenus(DEFAULT_WALAS_MENUS)}
                      className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 font-semibold text-teal-800 cursor-pointer"
                    >
                      Default Walas (Walas + Monitor + Rekap)
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewAllowedMenus(DEFAULT_REGULAR_ADMIN_MENUS)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      Scan &amp; Monitor Saja
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewAllowedMenus(TOGGLEABLE_ADMIN_MENUS.map((m) => m.id))}
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 font-semibold text-emerald-800 cursor-pointer"
                    >
                      Ceklis Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewAllowedMenus([])}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 font-semibold text-rose-700 cursor-pointer"
                    >
                      Nonaktifkan Semua
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {TOGGLEABLE_ADMIN_MENUS.map((menu) => {
                    const checked = newAllowedMenus.includes(menu.id);
                    return (
                      <label
                        key={menu.id}
                        className={`flex items-start gap-2 p-2 rounded-lg border text-xs cursor-pointer transition ${
                          checked
                            ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setNewAllowedMenus((prev) => toggleMenuInList(prev, menu.id))
                          }
                          className="mt-0.5 w-3.5 h-3.5 accent-emerald-600 rounded"
                        />
                        <div className="min-w-0">
                          <p className="font-bold leading-tight">{menu.label}</p>
                          <p className="text-[10px] text-slate-500 leading-snug">{menu.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Role explanation cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-xs">
          <div className="flex items-center gap-2 mb-1.5 font-bold text-amber-900">
            <ShieldCheck className="w-4 h-4 text-amber-600" />
            <span>Super Admin</span>
          </div>
          <p className="text-slate-600 leading-relaxed">
            Akses penuh login portal, kelola database (tambah, upload, kurangi/hapus), dan kelola akun admin lain.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs">
          <div className="flex items-center gap-2 mb-1.5 font-bold text-emerald-900">
            <UserIcon className="w-4 h-4 text-emerald-600" />
            <span>Status Izin Login Admin</span>
          </div>
          <p className="text-slate-600 leading-relaxed">
            Hanya akun dengan status <b>Admin Aktif</b> yang dapat masuk melalui gerbang login portal presensi.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-xs">
          <div className="flex items-center gap-2 mb-1.5 font-bold text-blue-900">
            <Cloud className="w-4 h-4 text-blue-600" />
            <span>Sinkronisasi Cloud Real-Time</span>
          </div>
          <p className="text-slate-600 leading-relaxed">
            Penambahan admin, pembaruan kata sandi, serta pengurangan akun otomatis sinkron di semua perangkat admin.
          </p>
        </div>
      </div>

      {/* Kontrol Admin: Live KPI & Real-Time Supervision Panel */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-emerald-700 text-white">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Panel Kontrol &amp; Sensor Pengawasan Sesi (Mode Ujian)
              </h3>
              <p className="text-[11px] text-slate-500">
                Sensor aktif mendeteksi instan apabila ada akun keluar dari menu aplikasi, menutup aplikasi, membuat tab baru, membagi layar, atau login di 2 tempat.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onToggleAdminNotifications && (
              <button
                type="button"
                onClick={onToggleAdminNotifications}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                  adminNotificationsEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                    : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                }`}
                title="Hidupkan atau matikan popup notifikasi real-time admin"
              >
                {adminNotificationsEnabled ? (
                  <Bell className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <BellOff className="w-3.5 h-3.5 text-rose-500" />
                )}
                <span>Notifikasi: {adminNotificationsEnabled ? 'Hidup' : 'Mati'}</span>
              </button>
            )}

            {onToggleActivityRecording && (
              <button
                type="button"
                onClick={onToggleActivityRecording}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                  activityRecordingEnabled
                    ? 'bg-sky-50 text-sky-900 border-sky-300 hover:bg-sky-100'
                    : 'bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200'
                }`}
                title="Hidupkan atau matikan perekaman log aktivitas dan deteksi sesi"
              >
                {activityRecordingEnabled ? (
                  <Radio className="w-3.5 h-3.5 text-rose-600 animate-pulse" />
                ) : (
                  <PauseCircle className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>Perekaman: {activityRecordingEnabled ? 'Hidup' : 'Mati'}</span>
              </button>
            )}

            {onToggleProctorSound && (
              <button
                type="button"
                onClick={onToggleProctorSound}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                  proctorSoundEnabled && adminNotificationsEnabled
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {proctorSoundEnabled && adminNotificationsEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-amber-600" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>
                  {proctorSoundEnabled && adminNotificationsEnabled
                    ? 'Suara Sensor Aktif'
                    : 'Suara Senyap'}
                </span>
              </button>
            )}

            <span
              className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border ${
                activityRecordingEnabled
                  ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  : 'text-slate-600 bg-slate-100 border-slate-200'
              }`}
            >
              {activityRecordingEnabled ? 'Sensor Ketat Real-Time' : 'Perekaman Nonaktif'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-800">Aktif di Browser</span>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            </div>
            <p className="text-2xl font-extrabold text-emerald-950 mt-1">{onlineUsers.length}</p>
            <p className="text-[10px] text-emerald-700 mt-0.5">Tanda hijau aktif di nama</p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700">Tidak Aktif / Keluar</span>
              <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
            </div>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{inactiveUsersCount}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Keluar tab / tutup browser</p>
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-900">Sedang Membagi Layar</span>
              <SplitSquareHorizontal className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-extrabold text-amber-950 mt-1">
              {splitScreenUsers.length}
            </p>
            <p className="text-[10px] text-amber-700 mt-0.5">Split-screen terdeteksi</p>
          </div>

          <div className="p-3.5 rounded-xl bg-rose-50/80 border border-rose-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-rose-900">Login di 2 Tempat</span>
              <MonitorSmartphone className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-2xl font-extrabold text-rose-950 mt-1">
              {multiLoginUsers.length}
            </p>
            <p className="text-[10px] text-rose-700 mt-0.5">Sesi aktif &ge; 2 perangkat/tab</p>
          </div>
        </div>

        {/* Currently Active Users Pills */}
        <div className="bg-emerald-50/60 p-3.5 rounded-xl border border-emerald-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <h4 className="text-xs font-extrabold text-emerald-950 uppercase tracking-wider">
                Aktif di Browser Sekarang ({onlineUsers.length} Akun)
              </h4>
            </div>
            <span className="text-[11px] text-emerald-800 font-medium">
              Tanda hijau berarti pengguna sedang berada di dalam portal
            </span>
          </div>

          {onlineUsers.length === 0 ? (
            <p className="text-xs text-slate-500 italic">Belum ada akun lain yang aktif di browser.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {onlineUsers.map((ou) => {
                const summary = presenceByUserId.get(ou.id);
                return (
                  <div
                    key={`online-${ou.id}`}
                    className="inline-flex flex-wrap items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-emerald-300 shadow-2xs text-xs"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                    <span className="font-bold text-emerald-900">{ou.name}</span>
                    <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      {ou.role === 'walas'
                        ? `Walas${ou.assignedClassId ? ` ${ou.assignedClassId}` : ''}`
                        : ou.role.replace('_', ' ')}
                    </span>
                    {summary?.currentTabLabel && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                        Tab: {summary.currentTabLabel}
                      </span>
                    )}
                    {ou.role !== 'super_admin' && summary?.isSplitScreen && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300">
                        Membagi Layar
                      </span>
                    )}
                    {ou.role !== 'super_admin' && summary?.isMultiLogin && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300">
                        {summary.activeSessionCount} Tempat
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Real-Time Super Admin Alerts Feed */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden">
          <div className="px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600" />
              <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                Log Pengawasan Sesi &amp; Pindah Tab ({filteredAlerts.length})
              </h4>
              {unreadAlertsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                  {unreadAlertsCount} Baru
                </span>
              )}
              <div className="inline-flex flex-wrap bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold gap-0.5">
                <button
                  type="button"
                  onClick={() => setAlertFilterMode('all')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer ${
                    alertFilterMode === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={() => setAlertFilterMode('tab')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer ${
                    alertFilterMode === 'tab' ? 'bg-indigo-600 text-white' : 'text-indigo-700'
                  }`}
                >
                  Pindah Tab
                </button>
                <button
                  type="button"
                  onClick={() => setAlertFilterMode('browser')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer ${
                    alertFilterMode === 'browser' ? 'bg-slate-700 text-white' : 'text-slate-600'
                  }`}
                >
                  Keluar/Masuk
                </button>
                <button
                  type="button"
                  onClick={() => setAlertFilterMode('warning')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer ${
                    alertFilterMode === 'warning' ? 'bg-amber-600 text-white' : 'text-amber-700'
                  }`}
                >
                  Split/2 Tempat
                </button>
              </div>
              <select
                value={selectedAlertUserId}
                onChange={(e) => setSelectedAlertUserId(e.target.value)}
                aria-label="Pilih admin log pengawasan"
                className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="all">Semua Admin ({alertAdminOptions.length})</option>
                {alertAdminOptions.map((adm) => (
                  <option key={adm.id} value={adm.id}>
                    {adm.name} ({adm.role})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onMarkAlertsRead && unreadAlertsCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAlertsRead}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Tandai Dibaca</span>
                </button>
              )}
              {onClearAlerts && monitoredAlerts.length > 0 && (
                confirmClearLog ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAlerts();
                        setConfirmClearLog(false);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Ya, Bersihkan
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearLog(false)}
                      className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearLog(true)}
                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                  >
                    Bersihkan Log
                  </button>
                )
              )}
            </div>
          </div>

          {!activityRecordingEnabled && (
            <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-[11px] font-semibold text-amber-900 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PauseCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Perekaman aktivitas sedang dimatikan. Aktivitas pindah tab, keluar browser, atau split-screen baru tidak direkam ke log.
                </span>
              </div>
              {onToggleActivityRecording && (
                <button
                  type="button"
                  onClick={onToggleActivityRecording}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  Hidupkan Perekaman
                </button>
              )}
            </div>
          )}

          {filteredAlerts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Belum ada catatan aktivitas (pindah tab, membagi layar, keluar browser, atau login di 2 tempat).
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70 max-h-72 overflow-y-auto">
              {filteredAlerts.slice(0, 40).map((alert) => {
                const badgeConfig =
                  alert.type === 'membagi_layar'
                    ? {
                        label: 'Membagi Layar',
                        cls: 'bg-amber-100 text-amber-800 border-amber-300',
                        icon: <SplitSquareHorizontal className="w-3.5 h-3.5 text-amber-600" />,
                      }
                    : alert.type === 'login_ganda'
                    ? {
                        label: `Login ${alert.activeSessionCount || 2} Tempat`,
                        cls: 'bg-rose-100 text-rose-800 border-rose-300',
                        icon: <MonitorSmartphone className="w-3.5 h-3.5 text-rose-600" />,
                      }
                    : alert.type === 'buat_tab_baru'
                    ? {
                        label: 'Buat Tab Baru',
                        cls: 'bg-orange-100 text-orange-800 border-orange-300',
                        icon: <PlusSquare className="w-3.5 h-3.5 text-orange-600" />,
                      }
                    : alert.type === 'keluar_aplikasi'
                    ? {
                        label: 'Keluar / Tutup Aplikasi',
                        cls: 'bg-rose-100 text-rose-800 border-rose-300',
                        icon: <AlertOctagon className="w-3.5 h-3.5 text-rose-600" />,
                      }
                    : alert.type === 'pindah_tab'
                    ? {
                        label: 'Pindah Menu Portal',
                        cls: 'bg-indigo-100 text-indigo-800 border-indigo-300',
                        icon: <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-600" />,
                      }
                    : alert.type === 'keluar_browser' || alert.type === 'logout'
                    ? {
                        label: alert.type === 'logout' ? 'Logout' : 'Keluar Menu / Pindah Tab',
                        cls: 'bg-slate-200 text-slate-800 border-slate-300',
                        icon: <LogOut className="w-3.5 h-3.5 text-slate-600" />,
                      }
                    : {
                        label: 'Kembali Aktif',
                        cls: 'bg-emerald-100 text-emerald-800 border-emerald-300',
                        icon: <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />,
                      };

                return (
                  <div
                    key={alert.id}
                    className={`px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                      !alert.isRead ? 'bg-amber-50/70' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5 shrink-0">{badgeConfig.icon}</div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">{alert.userName}</span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${badgeConfig.cls}`}
                          >
                            {badgeConfig.label}
                          </span>
                          {alert.fromTab && alert.toTab && (
                            <span className="text-[10px] font-mono text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                              {alert.fromTab} &rarr; {alert.toTab}
                            </span>
                          )}
                          {!alert.isRead && (
                            <span className="text-[10px] font-bold text-rose-600 uppercase">
                              Baru
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">{alert.message}</p>
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono shrink-0 sm:text-right">
                      <div>
                        {new Date(alert.createdAt).toLocaleString('id-ID', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </div>
                      {alert.deviceLabel && <div>{alert.deviceLabel}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold text-slate-800 text-sm">
              Daftar Akun Terdaftar di Database ({registeredUsers.length})
            </h3>
            <div className="inline-flex flex-wrap bg-slate-100 p-0.5 rounded-lg text-[11px] font-bold gap-0.5">
              <button
                type="button"
                onClick={() => setUserFilterMode('all')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  userFilterMode === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500'
                }`}
              >
                Semua ({registeredUsers.length})
              </button>
              <button
                type="button"
                onClick={() => setUserFilterMode('online')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer inline-flex items-center gap-1.5 ${
                  userFilterMode === 'online'
                    ? 'bg-emerald-700 text-white shadow-2xs'
                    : 'text-emerald-700'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>Aktif ({onlineUsers.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setUserFilterMode('warning')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer inline-flex items-center gap-1.5 ${
                  userFilterMode === 'warning'
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'text-amber-700'
                }`}
              >
                <span>Peringatan ({warningUsers.length})</span>
              </button>
            </div>
          </div>
          <span className="text-xs text-emerald-700 font-semibold flex items-center gap-1">
            <Lock className="w-3.5 h-3.5" />
            Kredensial Terenkripsi SHA-256
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {displayedRegisteredUsers.map((u) => {
            const isSelf = u.id === currentUser.id;
            const summary = presenceByUserId.get(u.id) || getUserPresenceSummary(u, currentUser.id, nowMs);
            const isOnline = summary.isOnline;
            const isRejected = u.approvalStatus === 'rejected';
            const hasAdminAccess = !isRejected && (u.role === 'super_admin' || u.isAdmin === true);
            const userMenuSet = getUserAllowedMenus(u);
            const activeMenuLabels = TOGGLEABLE_ADMIN_MENUS.filter((m) => userMenuSet.has(m.id)).map(
              (m) => m.label
            );

            return (
              <div
                key={u.id}
                className={`p-4 space-y-3 transition ${
                  u.role !== 'super_admin' && (summary.isMultiLogin || summary.isSplitScreen)
                    ? 'bg-amber-50/35 hover:bg-amber-50/60'
                    : isOnline
                    ? 'bg-emerald-50/25 hover:bg-emerald-50/45'
                    : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="relative shrink-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm ${
                          isOnline
                            ? 'bg-emerald-600 text-white ring-2 ring-emerald-200'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {u.name.charAt(0)}
                      </div>
                      <span
                        title={isOnline ? 'Aktif di Browser' : 'Tidak Aktif (Keluar Browser)'}
                        className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white shadow-xs ${
                          isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4
                          className={`font-bold text-sm inline-flex items-center gap-1.5 ${
                            isOnline ? 'text-emerald-900' : 'text-slate-700'
                          }`}
                        >
                          <span
                            title={isOnline ? 'Aktif di Browser' : 'Tidak Aktif'}
                            className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${
                              isOnline
                                ? 'bg-emerald-500 ring-2 ring-emerald-200'
                                : 'bg-slate-300'
                            }`}
                          />
                          <span>{u.name}</span>
                        </h4>
                        {isOnline ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-md">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span>{isSelf ? 'Aktif di Browser (Anda)' : 'Aktif di Browser'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 px-2 py-0.5 rounded-md">
                            <span>Tidak Aktif (Keluar Browser)</span>
                          </span>
                        )}
                        {isOnline && summary.currentTabLabel && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 px-2 py-0.5 rounded-md">
                            <ArrowLeftRight className="w-3 h-3" />
                            <span>Tab: {summary.currentTabLabel}</span>
                          </span>
                        )}
                        {u.role !== 'super_admin' && summary.isSplitScreen && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.5 rounded-md">
                            <SplitSquareHorizontal className="w-3 h-3" />
                            <span>Membagi Layar</span>
                          </span>
                        )}
                        {u.role !== 'super_admin' && summary.isMultiLogin && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300 px-2 py-0.5 rounded-md">
                            <MonitorSmartphone className="w-3 h-3" />
                            <span>Login di {summary.activeSessionCount} Tempat</span>
                          </span>
                        )}
                        {u.role !== 'super_admin' && (violationCountByUserId.get(u.id) || 0) > 0 && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-orange-100 text-orange-800 border border-orange-300 px-2 py-0.5 rounded-md">
                            <AlertOctagon className="w-3 h-3" />
                            <span>{violationCountByUserId.get(u.id)}x Keluar / Tab</span>
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            isRejected
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : hasAdminAccess
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {isRejected
                            ? 'Ditolak'
                            : hasAdminAccess
                            ? 'Login Aktif (Di-ACC)'
                            : 'Login Terkunci'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 font-mono">
                        @{u.username} • {u.email || 'tanpa email'}
                        {u.lastLoginAt &&
                          ` • Login terakhir ${new Date(u.lastLoginAt).toLocaleString('id-ID', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`}
                      </p>
                      {summary.activeSessions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {summary.activeSessions.map((sess) => (
                            <span
                              key={sess.sessionId}
                              className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              <span>{sess.deviceLabel}</span>
                              {sess.currentTabLabel && (
                                <span className="text-indigo-700 font-semibold">
                                  · {sess.currentTabLabel}
                                </span>
                              )}
                              {sess.isSplitScreen && (
                                <span className="text-amber-700 font-bold">· Split</span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                      {(() => {
                        const lastTabEvt = latestTabEventByUserId.get(u.id);
                        if (!lastTabEvt) return null;
                        return (
                          <p className="text-[11px] text-indigo-700 mt-1 font-medium flex flex-wrap items-center gap-1">
                            <ArrowLeftRight className="w-3 h-3 shrink-0" />
                            <span>
                              {lastTabEvt.type === 'pindah_tab' && lastTabEvt.fromTab && lastTabEvt.toTab
                                ? `Pindah tab: ${lastTabEvt.fromTab} → ${lastTabEvt.toTab}`
                                : lastTabEvt.message}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">
                              (
                              {new Date(lastTabEvt.createdAt).toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                              )
                            </span>
                          </p>
                        );
                      })()}
                      {u.role !== 'super_admin' && (
                        <p className="text-[11px] text-emerald-800 mt-1">
                          <span className="font-bold">Menu Aktif ({activeMenuLabels.length}):</span>{' '}
                          {activeMenuLabels.length > 0
                            ? activeMenuLabels.join(', ')
                            : 'Semua Menu Dinonaktifkan'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
                        u.role === 'super_admin'
                          ? 'bg-amber-100 text-amber-800'
                          : u.role === 'walas'
                          ? 'bg-teal-100 text-teal-800'
                          : u.role === 'guru'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {u.role === 'walas'
                        ? `WALAS${u.assignedClassId ? ` · KELAS ${u.assignedClassId}` : ''}`
                        : u.role.replace('_', ' ')}
                    </span>

                    {!isSelf && u.role !== 'super_admin' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (menuEditUserId === u.id) {
                              setMenuEditUserId(null);
                            } else {
                              setMenuEditUserId(u.id);
                              setEditingMenus(Array.from(getUserAllowedMenus(u)));
                              setEditingAssignedClassId(u.assignedClassId || '');
                            }
                          }}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition flex items-center gap-1 cursor-pointer ${
                            menuEditUserId === u.id
                              ? 'bg-emerald-700 text-white'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Atur Menu</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            isRejected ? handleApproveUser(u) : handleToggleAdminLogin(u)
                          }
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                            hasAdminAccess
                              ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {isRejected
                            ? 'ACC / Aktifkan'
                            : hasAdminAccess
                            ? 'Cabut Izin Login'
                            : 'Izinkan Login'}
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingTopProfile(false);
                        if (profileEditUserId === u.id) {
                          setProfileEditUserId(null);
                        } else {
                          setProfileEditUserId(u.id);
                          setEditingProfileName(u.name);
                          setEditingProfileEmail(u.email || '');
                        }
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition flex items-center gap-1 cursor-pointer ${
                        profileEditUserId === u.id
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Ubah Nama</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPasswordEditUserId(passwordEditUserId === u.id ? null : u.id);
                        setUpdatedPassword('');
                      }}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition flex items-center gap-1 cursor-pointer"
                    >
                      <Key className="w-3.5 h-3.5" />
                      <span>Ubah Sandi</span>
                    </button>

                    {users.length > 1 && !isSelf && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Hapus akun ${u.name} dari database?`)) {
                            onDeleteUser(u.id);
                          }
                        }}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                        title="Hapus Akun dari Database"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Checkable Menu Permissions Editor */}
                {menuEditUserId === u.id && u.role !== 'super_admin' && (
                  <div className="p-3.5 bg-emerald-50/50 rounded-xl border border-emerald-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-emerald-950">
                          Atur Akses Menu untuk {u.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Ceklis menu yang diizinkan lalu simpan. Perubahan berlaku seketika.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setEditingMenus(DEFAULT_WALAS_MENUS)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-teal-200 hover:bg-teal-50 font-semibold text-teal-800 cursor-pointer"
                        >
                          Default Walas
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMenus(DEFAULT_REGULAR_ADMIN_MENUS)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 font-semibold text-slate-700 cursor-pointer"
                        >
                          Default Scan &amp; Monitor
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingMenus(TOGGLEABLE_ADMIN_MENUS.map((m) => m.id))
                          }
                          className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-100 font-semibold text-emerald-800 cursor-pointer"
                        >
                          Ceklis Semua
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMenus([])}
                          className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 font-semibold text-rose-700 cursor-pointer"
                        >
                          Nonaktifkan Semua
                        </button>
                      </div>
                    </div>

                    {u.role === 'walas' && (
                      <div className="flex flex-wrap items-center gap-2 p-2.5 bg-white rounded-lg border border-emerald-200">
                        <label className="text-xs font-bold text-slate-700">
                          Kelas Binaan Walas:
                        </label>
                        <select
                          value={editingAssignedClassId}
                          onChange={(e) => setEditingAssignedClassId(e.target.value)}
                          className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                        >
                          <option value="">-- Pilih Kelas --</option>
                          {classes.map((cls) => (
                            <option key={cls} value={cls}>
                              Kelas {cls}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {TOGGLEABLE_ADMIN_MENUS.map((menu) => {
                        const checked = editingMenus.includes(menu.id);
                        return (
                          <button
                            key={menu.id}
                            type="button"
                            onClick={() =>
                              setEditingMenus((prev) => toggleMenuInList(prev, menu.id))
                            }
                            className={`flex items-start gap-2 p-2.5 rounded-lg border text-left text-xs transition cursor-pointer ${
                              checked
                                ? 'bg-white border-emerald-400 text-emerald-950 shadow-2xs'
                                : 'bg-slate-50 border-slate-200 text-slate-500'
                            }`}
                          >
                            {checked ? (
                              <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0">
                              <p className="font-bold leading-tight">{menu.label}</p>
                              <p className="text-[10px] text-slate-500 leading-snug">
                                {menu.description}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setMenuEditUserId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-800 cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleSaveUserMenus(u)}
                        className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                      >
                        {isSaving ? 'Menyimpan...' : 'Simpan Hak Akses Menu'}
                      </button>
                    </div>
                  </div>
                )}

                {profileEditUserId === u.id && (
                  <div className="pl-13 flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={editingProfileName}
                      onChange={(e) => setEditingProfileName(e.target.value)}
                      placeholder="Nama Lengkap..."
                      className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-emerald-500 min-w-[200px]"
                    />
                    <input
                      type="email"
                      value={editingProfileEmail}
                      onChange={(e) => setEditingProfileEmail(e.target.value)}
                      placeholder="Email (opsional)..."
                      className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-emerald-500 min-w-[180px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveProfile(u)}
                      disabled={isSaving || !editingProfileName.trim()}
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                    >
                      Simpan Nama
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileEditUserId(null)}
                      className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                )}

                {passwordEditUserId === u.id && (
                  <div className="pl-13 flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="password"
                      value={updatedPassword}
                      onChange={(e) => setUpdatedPassword(e.target.value)}
                      placeholder="Masukkan kata sandi baru..."
                      className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveNewPassword(u.id)}
                      disabled={isSaving || !updatedPassword.trim()}
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                    >
                      Simpan Sandi
                    </button>
                    <button
                      type="button"
                      onClick={() => setPasswordEditUserId(null)}
                      className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-700"
                    >
                      Batal
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Pengaturan Urutan Menu Sidebar (Super Admin Only) */}
      {isSuperAdmin && onSaveMenuOrder && (() => {
        const mergedIds = mergeWithDefaultMenuOrder(menuOrder);
        const metaMap = new Map(ALL_SIDEBAR_MENU_META.map((m) => [m.id, m]));
        const orderedMeta = mergedIds
          .map((id) => metaMap.get(id))
          .filter((m): m is NonNullable<typeof m> => Boolean(m));
        const filteredMeta =
          menuOrderGroupFilter === 'all'
            ? orderedMeta
            : orderedMeta.filter((m) => m.group === menuOrderGroupFilter);

        const moveStepInFiltered = (itemId: string, dir: -1 | 1) => {
          const visIdx = filteredMeta.findIndex((m) => m.id === itemId);
          const targetIdx = visIdx + dir;
          if (visIdx < 0 || targetIdx < 0 || targetIdx >= filteredMeta.length) return;
          const targetId = filteredMeta[targetIdx].id;

          const idxA = mergedIds.indexOf(itemId);
          const idxB = mergedIds.indexOf(targetId);
          if (idxA < 0 || idxB < 0) return;
          const next = [...mergedIds];
          next[idxA] = targetId;
          next[idxB] = itemId;
          onSaveMenuOrder(next);
          showNotice('Urutan menu sidebar berhasil diperbarui.');
        };

        const moveDropOrder = (sourceId: string, targetId: string) => {
          if (sourceId === targetId) return;
          const fromIdx = mergedIds.indexOf(sourceId);
          const toIdx = mergedIds.indexOf(targetId);
          if (fromIdx < 0 || toIdx < 0) return;
          const next = [...mergedIds];
          const [removed] = next.splice(fromIdx, 1);
          const insertIdx = next.indexOf(targetId);
          next.splice(fromIdx < toIdx ? insertIdx + 1 : insertIdx, 0, removed);
          onSaveMenuOrder(next);
          showNotice('Urutan menu sidebar berhasil diperbarui.');
        };

        return (
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <ArrowUpDown className="w-4 h-4 text-emerald-700" />
                  <span>Atur Urutan Menu Sidebar</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Seret baris menu atau klik tombol naik/turun untuk mengubah urutan tampil di sidebar untuk seluruh akun.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSaveMenuOrder([...DEFAULT_SIDEBAR_MENU_ORDER]);
                  showNotice('Urutan menu dikembalikan ke susunan awal.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['all', 'Admin', 'Guru', 'Super Admin', 'Siswa'] as const).map((grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setMenuOrderGroupFilter(grp)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    menuOrderGroupFilter === grp
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {grp === 'all' ? `Semua (${orderedMeta.length})` : grp}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-96 overflow-y-auto pr-1">
              {filteredMeta.map((item, idx) => {
                const isDragging = draggedOrderMenuId === item.id;
                const badgeCls =
                  item.group === 'Super Admin'
                    ? 'bg-amber-100 text-amber-800 border-amber-200'
                    : item.group === 'Guru'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : item.group === 'Siswa'
                    ? 'bg-sky-100 text-sky-800 border-sky-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200';

                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDraggedOrderMenuId(item.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedOrderMenuId) {
                        moveDropOrder(draggedOrderMenuId, item.id);
                        setDraggedOrderMenuId(null);
                      }
                    }}
                    onDragEnd={() => setDraggedOrderMenuId(null)}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs transition cursor-grab active:cursor-grabbing ${
                      isDragging
                        ? 'opacity-50 bg-emerald-50 border-emerald-400'
                        : 'bg-slate-50/70 border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="w-5 h-5 rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-500 flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 truncate">{item.label}</p>
                        <span
                          className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold border ${badgeCls}`}
                        >
                          {item.group}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveStepInFiltered(item.id, -1)}
                        title="Naikkan urutan"
                        className="p-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 disabled:opacity-30 text-slate-700 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === filteredMeta.length - 1}
                        onClick={() => moveStepInFiltered(item.id, 1)}
                        title="Turunkan urutan"
                        className="p-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 disabled:opacity-30 text-slate-700 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Kurangi / Hapus Data Database (Super Admin Only) */}
      <div className="bg-white p-5 rounded-2xl border border-rose-200/80 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-rose-600" />
            <span>Kurangi / Hapus Data Database</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Penghapusan akan langsung disinkronkan dan memengaruhi data di semua sesi Admin secara permanen.
          </p>
        </div>

        {/* Delete by Class */}
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <label className="block text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-slate-500" />
            <span>Kurangi Data Siswa Per Kelas</span>
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={selectedClassToReduce}
              onChange={(e) => setSelectedClassToReduce(e.target.value)}
              className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
            >
              <option value="">-- Pilih Kelas untuk Dihapus --</option>
              {classes.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls} ({students.filter((s) => s.classId === cls).length} siswa)
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedClassToReduce}
              onClick={async () => {
                if (!selectedClassToReduce) return;
                if (
                  window.confirm(
                    `Hapus seluruh siswa Kelas ${selectedClassToReduce} beserta log presensinya dari database?`
                  )
                ) {
                  await onDeleteStudentsByClass(selectedClassToReduce);
                  showNotice(`Seluruh siswa Kelas ${selectedClassToReduce} telah dihapus dari database.`);
                  setSelectedClassToReduce('');
                }
              }}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold rounded-xl transition cursor-pointer"
            >
              Hapus Kelas
            </button>
          </div>
        </div>

        {/* Bulk Clear Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
          {onClearAttendance && (
            <button
              type="button"
              disabled={attendanceRecords.length === 0}
              onClick={async () => {
                if (window.confirm(`Kosongkan semua (${attendanceRecords.length}) catatan presensi di Cloud Database? Master data siswa tetap ada.`)) {
                  await onClearAttendance();
                  showNotice('Seluruh riwayat presensi di Cloud Database telah dikosongkan.');
                }
              }}
              className="px-3 py-2.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition cursor-pointer"
            >
              Kosongkan Presensi ({attendanceRecords.length})
            </button>
          )}

          <button
            type="button"
            disabled={students.length === 0}
            onClick={async () => {
              if (
                window.confirm(
                  `Hapus SEMUA (${students.length}) data siswa beserta log presensinya dari database?`
                )
              ) {
                await onClearAllStudents();
                showNotice('Seluruh data siswa telah dihapus dari database.');
              }
            }}
            className="px-3 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Kosongkan Semua Siswa ({students.length})
          </button>

          <button
            type="button"
            onClick={async () => {
              if (
                window.confirm(
                  'Muat ulang data awal 29 santri Kelas XII 1 dan kategori jadwal standar SMA IT AL ITTIHAD?'
                )
              ) {
                await onResetSystemData();
                showNotice('Database awal 29 santri XII 1 berhasil dimuat ke Cloud Database.');
              }
            }}
            className="px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Pulihkan Awal</span>
          </button>
        </div>
      </div>
    </div>
  );
}
