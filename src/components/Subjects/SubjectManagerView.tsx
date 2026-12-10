import React, { useMemo, useState } from 'react';
import {
  ExamSubject,
  ExamSubjectTargetScope,
  SchoolClass,
  Teacher,
  User,
} from '../../types';
import { sanitizeDocId } from '../../services/crypto';
import { normalizeSubjectKey } from '../../utils/subjectAttendance';
import {
  doesClassMatchExamSubject,
  extractExamGradeLevel,
  getAvailableGradeLevels,
  resolveSubjectEffectiveClassIds,
} from '../Exam/examUtils';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Edit3,
  Filter,
  Layers,
  Loader2,
  Plus,
  School,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';

interface SubjectManagerViewProps {
  examSubjects: ExamSubject[];
  teachers: Teacher[];
  users: User[];
  availableClasses: string[];
  schoolClasses: SchoolClass[];
  currentUser: User;
  onSaveSubject: (subject: ExamSubject) => Promise<void>;
  onDeleteSubject: (subjectId: string) => Promise<void>;
}

function suggestSubjectCode(subjectName: string): string {
  const words = subjectName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 6);
  const initials = words.map((w) => w[0]).join('');
  return initials.slice(0, 6);
}

export function SubjectManagerView({
  examSubjects,
  teachers,
  users,
  availableClasses,
  schoolClasses,
  currentUser,
  onSaveSubject,
  onDeleteSubject,
}: SubjectManagerViewProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const canManage =
    isSuperAdmin ||
    (currentUser.isAdmin === true &&
      currentUser.approvalStatus !== 'pending' &&
      currentUser.approvalStatus !== 'rejected');

  // Filter & Search States
  const [searchQuery, setSearchQuery] = useState('');
  const [filterClassOrLevel, setFilterClassOrLevel] = useState<string>('all');
  const [filterTeacherId, setFilterTeacherId] = useState<string>('all');

  // Modal Create/Edit States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [teacherUserIds, setTeacherUserIds] = useState<string[]>([]);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [targetScope, setTargetScope] = useState<ExamSubjectTargetScope>('kelas');
  const [gradeLevels, setGradeLevels] = useState<string[]>([]);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [allowStudentSeeScore, setAllowStudentSeeScore] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Delete Confirmation & Toast
  const [deleteTarget, setDeleteTarget] = useState<ExamSubject | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSyncingFromTeachers, setIsSyncingFromTeachers] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const availableLevels = useMemo(
    () => getAvailableGradeLevels(availableClasses, schoolClasses),
    [availableClasses, schoolClasses]
  );

  const classesByLevel = useMemo(() => {
    const map = new Map<string, string[]>();
    availableLevels.forEach((lvl) => map.set(lvl, []));
    availableClasses.forEach((cls) => {
      const lvl = extractExamGradeLevel(cls, schoolClasses);
      const list = map.get(lvl) || [];
      list.push(cls);
      map.set(lvl, list);
    });
    return map;
  }, [availableLevels, availableClasses, schoolClasses]);

  // Unified teacher & staff candidate pool (`tchacc-${teacher.id}` for master teachers + staff users)
  const assignableTeachers = useMemo(() => {
    const list: Array<{
      userId: string;
      name: string;
      subtitle: string;
      badgeNumber?: string;
      subjects: string[];
    }> = [];
    const seenIds = new Set<string>();

    teachers
      .filter((t) => t.status === 'aktif')
      .forEach((t) => {
        const uid = `tchacc-${t.id}`;
        seenIds.add(uid);
        list.push({
          userId: uid,
          name: t.name,
          subtitle: [
            `Badge ${t.badgeNumber}`,
            t.assignedClassId ? `Walas ${t.assignedClassId}` : t.position || 'Guru Mapel',
          ]
            .filter(Boolean)
            .join(' · '),
          badgeNumber: t.badgeNumber,
          subjects: t.subjects || [],
        });
      });

    users
      .filter(
        (u) =>
          u.role !== 'siswa' &&
          u.approvalStatus !== 'rejected' &&
          !seenIds.has(u.id) &&
          !(u.teacherId && seenIds.has(`tchacc-${u.teacherId}`))
      )
      .forEach((u) => {
        seenIds.add(u.id);
        list.push({
          userId: u.id,
          name: u.name,
          subtitle: `${u.role.replace('_', ' ').toUpperCase()}${
            u.assignedClassId ? ` · ${u.assignedClassId}` : ''
          }`,
          subjects: [],
        });
      });

    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [teachers, users]);

  const teacherMap = useMemo(
    () => new Map(assignableTeachers.map((t) => [t.userId, t])),
    [assignableTeachers]
  );

  // Detect subjects present on teacher profiles that aren't in examSubjects yet
  const unregisteredTeacherSubjects = useMemo(() => {
    const existingKeys = new Set(examSubjects.map((s) => normalizeSubjectKey(s.name)));
    const map = new Map<string, { name: string; teacherUserIds: string[] }>();

    teachers
      .filter((t) => t.status === 'aktif')
      .forEach((t) => {
        const uid = `tchacc-${t.id}`;
        (t.subjects || []).forEach((rawSub) => {
          const clean = rawSub.trim();
          if (!clean) return;
          const key = normalizeSubjectKey(clean);
          if (existingKeys.has(key)) return;
          const cur = map.get(key);
          if (!cur) {
            map.set(key, { name: clean, teacherUserIds: [uid] });
          } else if (!cur.teacherUserIds.includes(uid)) {
            cur.teacherUserIds.push(uid);
          }
        });
      });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [examSubjects, teachers]);

  const inferScopeFromSubject = (sub: ExamSubject): ExamSubjectTargetScope => {
    if (sub.targetScope) return sub.targetScope;
    if ((sub.gradeLevels || []).length > 0) return 'angkatan';
    if ((sub.classIds || []).length > 0) return 'kelas';
    return 'semua';
  };

  const filteredSubjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return examSubjects.filter((sub) => {
      if (filterTeacherId !== 'all' && !(sub.teacherUserIds || []).includes(filterTeacherId)) {
        return false;
      }
      if (filterClassOrLevel !== 'all') {
        if (filterClassOrLevel.startsWith('level:')) {
          const lvl = filterClassOrLevel.slice('level:'.length);
          const scope = inferScopeFromSubject(sub);
          const subLevels = (sub.gradeLevels || []).map((g) => g.toUpperCase());
          const subClasses = sub.classIds || [];
          const matchesLevel =
            scope === 'semua' ||
            subLevels.includes(lvl) ||
            subClasses.some((c) => extractExamGradeLevel(c, schoolClasses) === lvl);
          if (!matchesLevel) return false;
        } else {
          if (!doesClassMatchExamSubject(filterClassOrLevel, sub, schoolClasses)) {
            return false;
          }
        }
      }
      if (!q) return true;
      const teacherNames = (sub.teacherUserIds || [])
        .map((id) => teacherMap.get(id)?.name || '')
        .join(' ')
        .toLowerCase();
      return (
        sub.name.toLowerCase().includes(q) ||
        sub.code.toLowerCase().includes(q) ||
        (sub.description || '').toLowerCase().includes(q) ||
        teacherNames.includes(q)
      );
    });
  }, [examSubjects, filterTeacherId, filterClassOrLevel, searchQuery, schoolClasses, teacherMap]);

  const stats = useMemo(() => {
    const teacherIds = new Set<string>();
    let classScopedCount = 0;
    let missingTeacherCount = 0;

    examSubjects.forEach((sub) => {
      (sub.teacherUserIds || []).forEach((id) => teacherIds.add(id));
      if ((sub.teacherUserIds || []).length === 0) missingTeacherCount++;
      const scope = inferScopeFromSubject(sub);
      if (scope !== 'semua') classScopedCount++;
    });

    return {
      totalSubjects: examSubjects.length,
      assignedTeachersCount: teacherIds.size,
      classScopedCount,
      missingTeacherCount,
    };
  }, [examSubjects]);

  const filteredTeacherCandidates = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return assignableTeachers;
    return assignableTeachers.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.badgeNumber || '').toLowerCase().includes(q) ||
        t.subjects.some((s) => s.toLowerCase().includes(q))
    );
  }, [assignableTeachers, teacherSearch]);

  const openCreateModal = () => {
    setEditingId(null);
    setCode('');
    setCodeManuallyEdited(false);
    setName('');
    setDescription('');
    setTeacherUserIds([]);
    setTeacherSearch('');
    setTargetScope(availableClasses.length > 0 ? 'kelas' : 'semua');
    setGradeLevels([]);
    setClassIds([]);
    setAllowStudentSeeScore(false);
    setIsModalOpen(true);
  };

  const openEditModal = (sub: ExamSubject) => {
    const scope = inferScopeFromSubject(sub);
    setEditingId(sub.id);
    setCode(sub.code);
    setCodeManuallyEdited(true);
    setName(sub.name);
    setDescription(sub.description || '');
    setTeacherUserIds([...(sub.teacherUserIds || [])]);
    setTeacherSearch('');
    setTargetScope(scope);
    setGradeLevels([...(sub.gradeLevels || [])]);
    setClassIds([...(sub.classIds || [])]);
    setAllowStudentSeeScore(Boolean(sub.allowStudentSeeScore));
    setIsModalOpen(true);
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!editingId && !codeManuallyEdited) {
      setCode(suggestSubjectCode(val));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanCode = (code.trim() || suggestSubjectCode(cleanName) || 'MPL').toUpperCase();
    if (!cleanName) return;

    // Prevent duplicate name when creating or renaming
    const dup = examSubjects.find(
      (s) =>
        s.id !== editingId &&
        normalizeSubjectKey(s.name) === normalizeSubjectKey(cleanName)
    );
    if (dup) {
      setToast({
        type: 'error',
        text: `Mata pelajaran "${dup.name}" sudah ada. Gunakan tombol Edit pada mapel tersebut.`,
      });
      return;
    }

    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = editingId ? examSubjects.find((s) => s.id === editingId) : undefined;
      const effectiveGrades = targetScope === 'angkatan' ? gradeLevels : [];
      const effectiveClasses =
        targetScope === 'semua'
          ? []
          : targetScope === 'angkatan'
          ? resolveSubjectEffectiveClassIds(
              {
                id: 'tmp',
                code: cleanCode,
                name: cleanName,
                teacherUserIds: [],
                targetScope: 'angkatan',
                gradeLevels: effectiveGrades,
                classIds: [],
                createdAt: nowIso,
              },
              availableClasses,
              schoolClasses
            )
          : classIds;

      const payload: ExamSubject = {
        id:
          editingId ||
          sanitizeDocId(`${cleanCode.toLowerCase()}-${Date.now()}`, 'sub'),
        code: cleanCode,
        name: cleanName,
        description: description.trim() || undefined,
        teacherUserIds,
        targetScope,
        gradeLevels: effectiveGrades,
        classIds: effectiveClasses,
        allowStudentSeeScore,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await onSaveSubject(payload);
      setIsModalOpen(false);
      setToast({
        type: 'success',
        text: editingId
          ? `Mata pelajaran "${payload.name}" berhasil diperbarui.`
          : `Mata pelajaran "${payload.name}" berhasil ditambahkan.`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncFromTeachers = async () => {
    if (!canManage || unregisteredTeacherSubjects.length === 0) return;
    setIsSyncingFromTeachers(true);
    try {
      const nowIso = new Date().toISOString();
      await Promise.all(
        unregisteredTeacherSubjects.map((item, idx) => {
          const autoCode = suggestSubjectCode(item.name) || `MPL${idx + 1}`;
          return onSaveSubject({
            id: sanitizeDocId(`${autoCode.toLowerCase()}-${Date.now()}-${idx}`, 'sub'),
            code: autoCode,
            name: item.name,
            teacherUserIds: item.teacherUserIds,
            targetScope: 'semua',
            gradeLevels: [],
            classIds: [],
            allowStudentSeeScore: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        })
      );
      setToast({
        type: 'success',
        text: `${unregisteredTeacherSubjects.length} mata pelajaran dari data guru berhasil disinkronkan. Klik Edit untuk memilih kelas spesifik jika diperlukan.`,
      });
    } finally {
      setIsSyncingFromTeachers(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await onDeleteSubject(deleteTarget.id);
      setToast({
        type: 'success',
        text: `Mata pelajaran "${deleteTarget.name}" telah dihapus.`,
      });
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-semibold ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Kelola Mata Pelajaran
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Tambah &amp; edit mata pelajaran, tentukan guru pengampu, dan pilih kelas yang mempelajari mata pelajaran tersebut.
            </p>
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            {unregisteredTeacherSubjects.length > 0 && (
              <button
                type="button"
                disabled={isSyncingFromTeachers}
                onClick={handleSyncFromTeachers}
                className="px-3.5 py-2 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {isSyncingFromTeachers ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Impor {unregisteredTeacherSubjects.length} Mapel dari Guru</span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Mata Pelajaran</span>
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Mapel
          </p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {stats.totalSubjects}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
            Guru Pengampu Aktif
          </p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
            {stats.assignedTeachersCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">
            Mapel Terpetakan Kelas
          </p>
          <p className="text-2xl font-bold text-teal-700 tabular-nums mt-1">
            {stats.classScopedCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600">
            Belum Ada Guru
          </p>
          <p className="text-2xl font-bold text-amber-600 tabular-nums mt-1">
            {stats.missingTeacherCount}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cari kode, nama mapel, atau guru..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 w-64"
            />
          </div>

          <div className="inline-flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={filterClassOrLevel}
              onChange={(e) => setFilterClassOrLevel(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">Semua Angkatan &amp; Kelas</option>
              {availableLevels.map((lvl) => (
                <option key={`level:${lvl}`} value={`level:${lvl}`}>
                  Angkatan {lvl}
                </option>
              ))}
              {availableClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>
          </div>

          <select
            value={filterTeacherId}
            onChange={(e) => setFilterTeacherId(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="all">Semua Guru Pengampu</option>
            {assignableTeachers.map((t) => (
              <option key={t.userId} value={t.userId}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        <span className="text-xs font-medium text-slate-500 tabular-nums">
          Menampilkan {filteredSubjects.length} dari {examSubjects.length} mata pelajaran
        </span>
      </div>

      {/* Subjects Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredSubjects.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-800">
              Belum Ada Data Mata Pelajaran
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Klik tombol &ldquo;Tambah Mata Pelajaran&rdquo; untuk membuat mata pelajaran baru, memilih guru pengampu, dan menentukan kelas yang belajar mapel tersebut.
            </p>
            {canManage && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Mata Pelajaran Pertama</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3 w-12">No</th>
                  <th className="px-4 py-3">Kode &amp; Nama Mata Pelajaran</th>
                  <th className="px-4 py-3">Guru Pengampu</th>
                  <th className="px-4 py-3">Kelas yang Belajar Mapel Ini</th>
                  {canManage && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSubjects.map((sub, idx) => {
                  const assigned = (sub.teacherUserIds || [])
                    .map((id) => teacherMap.get(id))
                    .filter((t): t is NonNullable<typeof t> => Boolean(t));
                  const scope = inferScopeFromSubject(sub);
                  const resolvedClasses = resolveSubjectEffectiveClassIds(
                    sub,
                    availableClasses,
                    schoolClasses
                  );

                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono font-bold text-[11px]">
                            {sub.code}
                          </span>
                          <span className="font-bold text-slate-900 text-sm">
                            {sub.name}
                          </span>
                        </div>
                        {sub.description && (
                          <p className="text-[11px] text-slate-500 mt-1">{sub.description}</p>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        {assigned.length === 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-semibold">
                            Belum dipilih
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {assigned.map((t) => (
                              <span
                                key={t.userId}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-semibold"
                              >
                                <Users className="w-3 h-3 shrink-0" />
                                <span>{t.name}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        {scope === 'semua' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                            <School className="w-3 h-3" />
                            Semua Kelas ({availableClasses.length} Rombel)
                          </span>
                        ) : scope === 'angkatan' ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap gap-1">
                              {(sub.gradeLevels || []).map((lvl) => (
                                <span
                                  key={lvl}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[11px] font-bold"
                                >
                                  <Layers className="w-3 h-3" />
                                  Angkatan {lvl}
                                </span>
                              ))}
                            </div>
                            {resolvedClasses.length > 0 && (
                              <p className="text-[11px] text-slate-500">
                                {resolvedClasses.join(', ')}
                              </p>
                            )}
                          </div>
                        ) : sub.classIds.length === 0 ? (
                          <span className="text-[11px] text-amber-600 font-semibold">
                            Belum ada kelas dipilih
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {sub.classIds.map((cls) => (
                              <span
                                key={cls}
                                className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold"
                              >
                                {cls}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      {canManage && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(sub)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 text-slate-700 hover:text-emerald-800 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(sub)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Hapus Mata Pelajaran"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-emerald-700" />
                <h3 className="text-base font-bold text-slate-900">
                  {editingId ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran Baru'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Kode Mapel *
                  </label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => {
                      setCodeManuallyEdited(true);
                      setCode(e.target.value.toUpperCase());
                    }}
                    placeholder="Contoh: MTK"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Nama Mata Pelajaran *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="Contoh: Matematika Wajib"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Keterangan (Opsional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Contoh: Mata pelajaran wajib semester ganjil/genap"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Pilih Guru Pengampu */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="font-bold text-slate-800 block">
                      Pilih Guru Pengampu ({teacherUserIds.length} terpilih)
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Guru yang dipilih otomatis berhak mengakses presensi, rekap, remedial, dan bank soal mapel ini.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {assignableTeachers.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setTeacherUserIds(assignableTeachers.map((t) => t.userId))
                          }
                          className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          Pilih Semua
                        </button>
                        {teacherUserIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setTeacherUserIds([])}
                            className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-600 cursor-pointer"
                          >
                            Kosongkan
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={teacherSearch}
                    onChange={(e) => setTeacherSearch(e.target.value)}
                    placeholder="Cari nama guru atau no badge..."
                    className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {filteredTeacherCandidates.length === 0 ? (
                  <p className="text-[11px] text-slate-500 py-2">
                    Belum ada guru aktif ditemukan. Tambahkan guru terlebih dahulu pada menu Kelola Guru.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                    {filteredTeacherCandidates.map((t) => {
                      const checked = teacherUserIds.includes(t.userId);
                      return (
                        <label
                          key={t.userId}
                          className={`p-2.5 rounded-lg border flex items-start gap-2 cursor-pointer transition ${
                            checked
                              ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setTeacherUserIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== t.userId)
                                  : [...prev, t.userId]
                              )
                            }
                            className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-bold truncate">{t.name}</p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {t.subtitle}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Pilih Kelas yang Belajar Mapel Ini */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div>
                  <label className="font-bold text-slate-800 block mb-1.5">
                    Pilih Kelas yang Belajar Mata Pelajaran Ini
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      {
                        id: 'kelas' as ExamSubjectTargetScope,
                        title: 'Pilih Kelas Spesifik',
                        desc: 'Tentukan satu atau beberapa kelas',
                      },
                      {
                        id: 'angkatan' as ExamSubjectTargetScope,
                        title: 'Per Angkatan (X / XI / XII)',
                        desc: 'Seluruh kelas pada tingkat terpilih',
                      },
                      {
                        id: 'semua' as ExamSubjectTargetScope,
                        title: 'Semua Kelas',
                        desc: 'Berlaku untuk seluruh rombel aktif',
                      },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTargetScope(opt.id)}
                        className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                          targetScope === opt.id
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <p className="font-bold text-xs">{opt.title}</p>
                        <p
                          className={`text-[10px] mt-0.5 ${
                            targetScope === opt.id ? 'text-emerald-100' : 'text-slate-500'
                          }`}
                        >
                          {opt.desc}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {targetScope === 'kelas' && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-teal-800">
                        Kelas Terpilih ({classIds.length} dari {availableClasses.length}):
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {availableLevels.map((lvl) => {
                          const lvlClasses = classesByLevel.get(lvl) || [];
                          if (lvlClasses.length === 0) return null;
                          const allSelected = lvlClasses.every((c) => classIds.includes(c));
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                setClassIds((prev) =>
                                  allSelected
                                    ? prev.filter((c) => !lvlClasses.includes(c))
                                    : Array.from(new Set([...prev, ...lvlClasses]))
                                )
                              }
                              className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-bold hover:bg-teal-100 cursor-pointer"
                            >
                              {allSelected ? `Lepas Angk. ${lvl}` : `+ Semua Angk. ${lvl}`}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => setClassIds([...availableClasses])}
                          className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 text-[10px] font-bold hover:bg-slate-100 cursor-pointer"
                        >
                          Semua Kelas
                        </button>
                        {classIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setClassIds([])}
                            className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-500 text-[10px] font-bold hover:bg-slate-100 cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    {availableClasses.length === 0 ? (
                      <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                        Belum ada daftar kelas. Tambahkan kelas terlebih dahulu di menu Kelola Kelas.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {availableClasses.map((cls) => {
                          const active = classIds.includes(cls);
                          return (
                            <button
                              key={cls}
                              type="button"
                              onClick={() =>
                                setClassIds((prev) =>
                                  active ? prev.filter((c) => c !== cls) : [...prev, cls]
                                )
                              }
                              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
                                active
                                  ? 'bg-emerald-700 border-emerald-700 text-white'
                                  : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-400'
                              }`}
                            >
                              {cls}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {targetScope === 'angkatan' && (
                  <div className="space-y-2 pt-1">
                    <span className="text-[11px] font-bold text-indigo-800 block">
                      Pilih Angkatan ({gradeLevels.length} terpilih):
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {availableLevels.map((lvl) => {
                        const active = gradeLevels.includes(lvl);
                        const lvlClasses = classesByLevel.get(lvl) || [];
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() =>
                              setGradeLevels((prev) =>
                                active ? prev.filter((g) => g !== lvl) : [...prev, lvl]
                              )
                            }
                            className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                              active
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'bg-white border-slate-300 text-slate-800 hover:border-indigo-400'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold">Angkatan {lvl}</span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {lvlClasses.length} kelas
                              </span>
                            </div>
                            <p
                              className={`text-[10px] mt-1 truncate ${
                                active ? 'text-indigo-100' : 'text-slate-500'
                              }`}
                            >
                              {lvlClasses.length > 0
                                ? lvlClasses.join(', ')
                                : `Semua rombel tingkat ${lvl}`}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <label className="p-3 rounded-lg border border-slate-200 bg-white flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowStudentSeeScore}
                  onChange={(e) => setAllowStudentSeeScore(e.target.checked)}
                  className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
                />
                <div>
                  <span className="font-bold text-slate-800 block">
                    Izinkan Siswa Melihat Skor Ujian Mapel Ini
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Jika dicentang, siswa di kelas terkait dapat melihat skor ujian mapel ini setelah selesai ujian.
                  </span>
                </div>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    isSaving ||
                    (targetScope === 'angkatan' && gradeLevels.length === 0) ||
                    (targetScope === 'kelas' && classIds.length === 0)
                  }
                  className="px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingId ? 'Simpan Perubahan' : 'Simpan Mata Pelajaran'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-sm w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Hapus Mata Pelajaran?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Anda yakin ingin menghapus mata pelajaran{' '}
                  <span className="font-semibold text-slate-800">{deleteTarget.name}</span>?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
