import React, { useMemo, useState } from 'react';
import { SchoolClass, Student, User } from '../../types';
import {
  School,
  Plus,
  Edit3,
  Trash2,
  UserCheck,
  Users,
  GraduationCap,
  Search,
  Save,
  X,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  ArrowUpCircle,
  ArrowRight,
} from 'lucide-react';

interface ClassManagerViewProps {
  schoolClasses: SchoolClass[];
  students: Student[];
  users: User[];
  onSaveClass: (cls: SchoolClass, previousName?: string) => Promise<void> | void;
  onDeleteClass: (cls: SchoolClass) => Promise<void> | void;
  onChangeClassWalas: (
    className: string,
    walasUserId: string,
    customWalasName?: string
  ) => Promise<void> | void;
  onGraduateStudents: (
    studentIds: string[],
    graduationYear: string,
    graduationNote: string
  ) => Promise<void> | void;
  onPromoteStudentsToClass?: (payload: {
    studentIds: string[];
    sourceClassName: string;
    targetClassName: string;
    targetLevel?: string;
    targetAcademicYear?: string;
  }) => Promise<void> | void;
}

interface MergedClassRow {
  docRecord?: SchoolClass;
  id: string;
  name: string;
  level: string;
  academicYear: string;
  walasUserId: string;
  walasName: string;
  notes: string;
  activeCount: number;
  graduatedCount: number;
  otherCount: number;
  totalCount: number;
}

function inferLevelFromName(name: string): string {
  const upper = name.trim().toUpperCase();
  if (upper.startsWith('XII') || upper.startsWith('12')) return 'XII';
  if (upper.startsWith('XI') || upper.startsWith('11')) return 'XI';
  if (upper.startsWith('X') || upper.startsWith('10')) return 'X';
  return 'Lainnya';
}

function suggestNextClassName(sourceName: string): { nextName: string; nextLevel: string } {
  const trimmed = sourceName.trim();
  const upper = trimmed.toUpperCase();
  if (upper.startsWith('XII') || upper.startsWith('12')) {
    return { nextName: trimmed, nextLevel: 'XII' };
  }
  if (upper.startsWith('XI')) {
    return { nextName: `XII${trimmed.slice(2)}`, nextLevel: 'XII' };
  }
  if (upper.startsWith('11')) {
    return { nextName: `12${trimmed.slice(2)}`, nextLevel: 'XII' };
  }
  if (upper.startsWith('X')) {
    return { nextName: `XI${trimmed.slice(1)}`, nextLevel: 'XI' };
  }
  if (upper.startsWith('10')) {
    return { nextName: `11${trimmed.slice(2)}`, nextLevel: 'XI' };
  }
  return { nextName: '', nextLevel: 'XI' };
}

export function ClassManagerView({
  schoolClasses,
  students,
  users,
  onSaveClass,
  onDeleteClass,
  onChangeClassWalas,
  onGraduateStudents,
  onPromoteStudentsToClass,
}: ClassManagerViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [notice, setNotice] = useState<string | null>(null);

  // Add / Edit modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<MergedClassRow | null>(null);
  const [formName, setFormName] = useState('');
  const [formLevel, setFormLevel] = useState('X');
  const [formAcademicYear, setFormAcademicYear] = useState('2025/2026');
  const [formWalasUserId, setFormWalasUserId] = useState('');
  const [formCustomWalasName, setFormCustomWalasName] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Quick change walas modal/inline state
  const [walasEditClass, setWalasEditClass] = useState<MergedClassRow | null>(null);
  const [walasSelectUserId, setWalasSelectUserId] = useState('');
  const [walasCustomInput, setWalasCustomInput] = useState('');

  // Graduate class modal state
  const [graduatingClassName, setGraduatingClassName] = useState<string | null>(null);
  const [gradYear, setGradYear] = useState(() => String(new Date().getFullYear()));
  const [gradNote, setGradNote] = useState(
    () => `Lulus Tahun Ajaran ${new Date().getFullYear() - 1}/${new Date().getFullYear()}`
  );
  const [selectedGradIds, setSelectedGradIds] = useState<Set<string>>(new Set());

  // Promote class modal state ("Naikkan Kelas")
  const [isPromoteOpen, setIsPromoteOpen] = useState(false);
  const [promoteSourceClass, setPromoteSourceClass] = useState('');
  const [promoteTargetMode, setPromoteTargetMode] = useState<'existing' | 'new'>('existing');
  const [promoteTargetExisting, setPromoteTargetExisting] = useState('');
  const [promoteTargetNewName, setPromoteTargetNewName] = useState('');
  const [promoteTargetLevel, setPromoteTargetLevel] = useState('XI');
  const [promoteAcademicYear, setPromoteAcademicYear] = useState(() => {
    const yr = new Date().getFullYear();
    return `${yr}/${yr + 1}`;
  });
  const [selectedPromoteIds, setSelectedPromoteIds] = useState<Set<string>>(new Set());
  const [promoteError, setPromoteError] = useState<string | null>(null);

  // In-app Delete confirmation state
  const [deleteConfirmRow, setDeleteConfirmRow] = useState<MergedClassRow | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  // Eligible staff accounts to be assigned as Wali Kelas
  const staffOptions = useMemo(
    () =>
      users
        .filter(
          (u) =>
            u.role !== 'siswa' &&
            u.approvalStatus !== 'pending' &&
            u.approvalStatus !== 'rejected'
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users]
  );

  // Merge explicitly created SchoolClass docs with any classes found in students or users
  const mergedClasses = useMemo<MergedClassRow[]>(() => {
    const byName = new Map<string, SchoolClass>();
    schoolClasses.forEach((sc) => {
      if (sc.name?.trim()) {
        byName.set(sc.name.trim(), sc);
      }
    });

    const allNames = new Set<string>(Array.from(byName.keys()));
    students.forEach((s) => {
      if (s.classId?.trim()) allNames.add(s.classId.trim());
    });
    users.forEach((u) => {
      if (u.role === 'walas' && u.assignedClassId?.trim()) {
        allNames.add(u.assignedClassId.trim());
      }
    });

    return Array.from(allNames)
      .map((name) => {
        const docRec = byName.get(name);
        const classStudents = students.filter((s) => s.classId === name);
        const activeCount = classStudents.filter((s) => s.status === 'aktif').length;
        const graduatedCount = classStudents.filter((s) => s.status === 'lulus').length;
        const otherCount = classStudents.length - activeCount - graduatedCount;

        // Resolve assigned walas: prioritize matching User with assignedClassId, then docRec fields
        const linkedWalasUser =
          (docRec?.walasUserId
            ? users.find((u) => u.id === docRec.walasUserId)
            : undefined) ||
          users.find((u) => u.role === 'walas' && u.assignedClassId === name) ||
          users.find((u) => u.assignedClassId === name);

        const walasUserId = linkedWalasUser?.id || docRec?.walasUserId || '';
        const walasName = linkedWalasUser?.name || docRec?.walasName || '';

        return {
          docRecord: docRec,
          id: docRec?.id || `cls-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name,
          level: docRec?.level || inferLevelFromName(name),
          academicYear: docRec?.academicYear || '2025/2026',
          walasUserId,
          walasName,
          notes: docRec?.notes || '',
          activeCount,
          graduatedCount,
          otherCount,
          totalCount: classStudents.length,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [schoolClasses, students, users]);

  const filteredClasses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedClasses.filter((row) => {
      if (levelFilter !== 'all' && row.level !== levelFilter) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.walasName.toLowerCase().includes(q) ||
        row.academicYear.toLowerCase().includes(q) ||
        row.notes.toLowerCase().includes(q)
      );
    });
  }, [mergedClasses, searchQuery, levelFilter]);

  const totalGraduatedStudents = useMemo(
    () => students.filter((s) => s.status === 'lulus').length,
    [students]
  );

  const openAddModal = () => {
    setEditingRow(null);
    setFormName('');
    setFormLevel('X');
    setFormAcademicYear('2025/2026');
    setFormWalasUserId('');
    setFormCustomWalasName('');
    setFormNotes('');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditModal = (row: MergedClassRow) => {
    setEditingRow(row);
    setFormName(row.name);
    setFormLevel(row.level || inferLevelFromName(row.name));
    setFormAcademicYear(row.academicYear || '2025/2026');
    setFormWalasUserId(row.walasUserId ? row.walasUserId : row.walasName ? '__custom__' : '');
    setFormCustomWalasName(!row.walasUserId && row.walasName ? row.walasName : '');
    setFormNotes(row.notes || '');
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    if (!cleanName) {
      setFormError('Nama kelas wajib diisi (contoh: X 1, XI IPA 1, XII 2).');
      return;
    }

    const isDuplicate = mergedClasses.some(
      (c) =>
        c.name.toLowerCase() === cleanName.toLowerCase() &&
        (!editingRow || c.name.toLowerCase() !== editingRow.name.toLowerCase())
    );
    if (isDuplicate) {
      setFormError(`Kelas "${cleanName}" sudah terdaftar.`);
      return;
    }

    const selectedStaff =
      formWalasUserId && formWalasUserId !== '__custom__'
        ? staffOptions.find((u) => u.id === formWalasUserId)
        : undefined;

    const finalWalasUserId = selectedStaff ? selectedStaff.id : undefined;
    const finalWalasName = selectedStaff
      ? selectedStaff.name
      : formWalasUserId === '__custom__'
      ? formCustomWalasName.trim() || undefined
      : undefined;

    const nowIso = new Date().toISOString();
    const docId =
      editingRow?.docRecord?.id ||
      `cls-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || Date.now()}`;

    const payload: SchoolClass = {
      id: docId,
      name: cleanName,
      level: formLevel,
      academicYear: formAcademicYear.trim() || '2025/2026',
      walasUserId: finalWalasUserId,
      walasName: finalWalasName,
      notes: formNotes.trim() || undefined,
      createdAt: editingRow?.docRecord?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    setIsSaving(true);
    try {
      await onSaveClass(payload, editingRow?.name);
      setIsFormOpen(false);
      showNotice(
        editingRow
          ? `Kelas "${cleanName}" berhasil diperbarui.${
              editingRow.name !== cleanName
                ? ` Data siswa & wali kelas dari "${editingRow.name}" ikut disesuaikan.`
                : ''
            }`
          : `Kelas baru "${cleanName}" berhasil ditambahkan.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const openWalasModal = (row: MergedClassRow) => {
    setWalasEditClass(row);
    setWalasSelectUserId(row.walasUserId ? row.walasUserId : row.walasName ? '__custom__' : '');
    setWalasCustomInput(!row.walasUserId && row.walasName ? row.walasName : '');
  };

  const handleConfirmChangeWalas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walasEditClass) return;
    setIsSaving(true);
    try {
      const actualUserId = walasSelectUserId === '__custom__' ? '' : walasSelectUserId;
      const customName = walasSelectUserId === '__custom__' ? walasCustomInput.trim() : undefined;
      await onChangeClassWalas(walasEditClass.name, actualUserId, customName);
      setWalasEditClass(null);
      showNotice(`Wali kelas untuk "${walasEditClass.name}" berhasil diperbarui.`);
    } finally {
      setIsSaving(false);
    }
  };

  const openGraduateModal = (className: string) => {
    const activeStudents = students.filter(
      (s) => s.classId === className && s.status === 'aktif'
    );
    setGraduatingClassName(className);
    setSelectedGradIds(new Set(activeStudents.map((s) => s.id)));
  };

  const handleConfirmGraduate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!graduatingClassName || selectedGradIds.size === 0) return;
    setIsSaving(true);
    try {
      await onGraduateStudents(
        Array.from(selectedGradIds),
        gradYear.trim() || String(new Date().getFullYear()),
        gradNote.trim() || `Lulus Angkatan ${gradYear.trim() || new Date().getFullYear()}`
      );
      setGraduatingClassName(null);
      showNotice(
        `${selectedGradIds.size} siswa kelas "${graduatingClassName}" telah ditandai berstatus Lulus.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const graduatingClassStudents = useMemo(
    () =>
      graduatingClassName
        ? students
            .filter((s) => s.classId === graduatingClassName && s.status === 'aktif')
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [graduatingClassName, students]
  );

  const promoteSourceStudents = useMemo(
    () =>
      promoteSourceClass
        ? students
            .filter((s) => s.classId === promoteSourceClass && s.status === 'aktif')
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [promoteSourceClass, students]
  );

  const setupPromotionTarget = (sourceClassName: string) => {
    const activeInSource = students.filter(
      (s) => s.classId === sourceClassName && s.status === 'aktif'
    );
    setSelectedPromoteIds(new Set(activeInSource.map((s) => s.id)));
    const { nextName, nextLevel } = suggestNextClassName(sourceClassName);
    const matchingExisting = mergedClasses.find(
      (c) =>
        c.name.toLowerCase() !== sourceClassName.toLowerCase() &&
        nextName &&
        c.name.toLowerCase() === nextName.toLowerCase()
    );
    const otherExisting = mergedClasses.filter(
      (c) => c.name.toLowerCase() !== sourceClassName.toLowerCase()
    );
    if (matchingExisting) {
      setPromoteTargetMode('existing');
      setPromoteTargetExisting(matchingExisting.name);
      setPromoteTargetNewName(matchingExisting.name);
      setPromoteTargetLevel(matchingExisting.level);
    } else if (nextName && nextName.toLowerCase() !== sourceClassName.toLowerCase()) {
      setPromoteTargetMode('new');
      setPromoteTargetNewName(nextName);
      setPromoteTargetExisting(otherExisting[0]?.name || '');
      setPromoteTargetLevel(nextLevel);
    } else if (otherExisting.length > 0) {
      setPromoteTargetMode('existing');
      setPromoteTargetExisting(otherExisting[0].name);
      setPromoteTargetNewName('');
      setPromoteTargetLevel(otherExisting[0].level);
    } else {
      setPromoteTargetMode('new');
      setPromoteTargetNewName('');
      setPromoteTargetExisting('');
      setPromoteTargetLevel('XI');
    }
    setPromoteError(null);
  };

  const openPromoteModal = (className?: string) => {
    const defaultSource =
      className ||
      mergedClasses.find((c) => c.activeCount > 0)?.name ||
      mergedClasses[0]?.name ||
      '';
    setPromoteSourceClass(defaultSource);
    if (defaultSource) {
      setupPromotionTarget(defaultSource);
    }
    setIsPromoteOpen(true);
  };

  const handleConfirmPromote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onPromoteStudentsToClass) return;
    if (!promoteSourceClass) {
      setPromoteError('Pilih kelas asal terlebih dahulu.');
      return;
    }
    const finalTarget = (
      promoteTargetMode === 'existing' ? promoteTargetExisting : promoteTargetNewName
    ).trim();
    if (!finalTarget) {
      setPromoteError('Masukkan atau pilih kelas tujuan kenaikan kelas.');
      return;
    }
    if (finalTarget.toLowerCase() === promoteSourceClass.toLowerCase()) {
      setPromoteError('Kelas tujuan harus berbeda dari kelas asal.');
      return;
    }
    if (selectedPromoteIds.size === 0) {
      setPromoteError('Pilih minimal 1 siswa yang akan dinaikkan kelas.');
      return;
    }

    setIsSaving(true);
    setPromoteError(null);
    try {
      await onPromoteStudentsToClass({
        studentIds: Array.from(selectedPromoteIds),
        sourceClassName: promoteSourceClass,
        targetClassName: finalTarget,
        targetLevel:
          promoteTargetMode === 'new' ? promoteTargetLevel : inferLevelFromName(finalTarget),
        targetAcademicYear: promoteAcademicYear.trim() || '2026/2027',
      });
      setIsPromoteOpen(false);
      showNotice(
        `${selectedPromoteIds.size} siswa dari Kelas "${promoteSourceClass}" berhasil dinaikkan ke Kelas "${finalTarget}".`
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
            Manajemen Rombongan Belajar
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-2">
            <School className="w-5 h-5 text-emerald-700" />
            <span>Kelola Kelas, Wali Kelas &amp; Kenaikan Kelas</span>
          </h2>
          <p className="text-slate-500 text-xs mt-0.5">
            Tambah atau edit nama kelas, atur Wali Kelas binaan, naikkan kelas siswa secara massal, serta tandai siswa yang sudah lulus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          {onPromoteStudentsToClass && (
            <button
              type="button"
              onClick={() => openPromoteModal()}
              disabled={mergedClasses.every((c) => c.activeCount === 0)}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
            >
              <ArrowUpCircle className="w-4 h-4" />
              <span>Naikkan Kelas</span>
            </button>
          )}

          <button
            type="button"
            onClick={openAddModal}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Kelas Baru</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Total Kelas</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{mergedClasses.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Rombel terdaftar</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
          <p className="text-[11px] font-bold text-emerald-700 uppercase">Wali Kelas Terisi</p>
          <p className="text-2xl font-extrabold text-emerald-900 mt-1">
            {mergedClasses.filter((c) => Boolean(c.walasName)).length}
          </p>
          <p className="text-[11px] text-emerald-600 mt-0.5">
            dari {mergedClasses.length} kelas
          </p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-blue-200 shadow-2xs">
          <p className="text-[11px] font-bold text-blue-700 uppercase">Siswa Aktif</p>
          <p className="text-2xl font-extrabold text-blue-900 mt-1">
            {students.filter((s) => s.status === 'aktif').length}
          </p>
          <p className="text-[11px] text-blue-600 mt-0.5">Santri aktif belajar</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-2xs">
          <p className="text-[11px] font-bold text-indigo-700 uppercase">Siswa Sudah Lulus</p>
          <p className="text-2xl font-extrabold text-indigo-900 mt-1">{totalGraduatedStudents}</p>
          <p className="text-[11px] text-indigo-600 mt-0.5">Alumni / Lulus</p>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama kelas, wali kelas, atau tahun ajaran..."
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:ring-2 focus:ring-emerald-500"
          >
            <option value="all">Semua Tingkat</option>
            <option value="X">Tingkat X</option>
            <option value="XI">Tingkat XI</option>
            <option value="XII">Tingkat XII</option>
            <option value="Lainnya">Lainnya</option>
          </select>
        </div>
      </div>

      {/* Class Cards Grid */}
      {filteredClasses.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center space-y-2">
          <School className="w-10 h-10 mx-auto text-slate-300" />
          <p className="text-sm font-bold text-slate-700">Belum ada kelas yang sesuai</p>
          <p className="text-xs text-slate-400">
            Klik &ldquo;Tambah Kelas Baru&rdquo; untuk membuat kelas dan menentukan wali kelasnya.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredClasses.map((row) => (
            <div
              key={row.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col justify-between gap-4 hover:border-emerald-300 transition"
            >
              <div className="space-y-3">
                {/* Card Top */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-extrabold uppercase">
                        Tingkat {row.level}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                        TA {row.academicYear}
                      </span>
                    </div>
                    <h3 className="text-lg font-extrabold text-slate-900 mt-1.5">
                      Kelas {row.name}
                    </h3>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(row)}
                      title="Edit Kelas & Wali Kelas"
                      className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmRow(row)}
                      disabled={!row.docRecord && row.totalCount > 0}
                      title={
                        !row.docRecord && row.totalCount > 0
                          ? 'Kelas otomatis terdeteksi dari data siswa. Edit atau pindahkan siswa terlebih dahulu.'
                          : 'Hapus Kelas'
                      }
                      className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-600 transition cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Wali Kelas Box */}
                <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-teal-700">
                      Wali Kelas (Walas)
                    </p>
                    <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                      {row.walasName || 'Belum ditentukan'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openWalasModal(row)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-teal-100 text-teal-800 border border-teal-300 text-[11px] font-bold shrink-0 cursor-pointer transition"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{row.walasName ? 'Ubah Walas' : 'Pilih Walas'}</span>
                  </button>
                </div>

                {/* Student Counts */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-100">
                    <p className="text-sm font-extrabold text-emerald-900">{row.activeCount}</p>
                    <p className="text-[10px] font-semibold text-emerald-700">Aktif</p>
                  </div>
                  <div className="p-2 rounded-xl bg-indigo-50 border border-indigo-100">
                    <p className="text-sm font-extrabold text-indigo-900">{row.graduatedCount}</p>
                    <p className="text-[10px] font-semibold text-indigo-700">Lulus</p>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-sm font-extrabold text-slate-800">{row.totalCount}</p>
                    <p className="text-[10px] font-semibold text-slate-500">Total</p>
                  </div>
                </div>

                {row.notes && (
                  <p className="text-[11px] text-slate-500 bg-slate-50 px-3 py-2 rounded-lg border border-slate-100">
                    {row.notes}
                  </p>
                )}
              </div>

              {/* Card Actions */}
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  <span>{row.otherCount > 0 ? `${row.otherCount} Mutasi/Cuti` : 'Rombel Siap'}</span>
                </span>

                {row.activeCount > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onPromoteStudentsToClass && (
                      <button
                        type="button"
                        onClick={() => openPromoteModal(row.name)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold transition cursor-pointer"
                      >
                        <ArrowUpCircle className="w-3.5 h-3.5" />
                        <span>Naikkan Kelas</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openGraduateModal(row.name)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold transition cursor-pointer"
                    >
                      <GraduationCap className="w-3.5 h-3.5" />
                      <span>Luluskan Siswa</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Tambah / Edit Kelas */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50">
              <div className="flex items-center gap-2">
                <School className="w-5 h-5 text-emerald-700" />
                <h3 className="font-bold text-slate-800 text-base">
                  {editingRow ? `Edit Kelas "${editingRow.name}"` : 'Tambah Kelas Baru'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Kelas / Rombel *
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFormName(val);
                    if (!editingRow) {
                      setFormLevel(inferLevelFromName(val));
                    }
                  }}
                  placeholder="Contoh: X 1, XI IPA 1, XII 2"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
                {editingRow && formName.trim() && formName.trim() !== editingRow.name && (
                  <p className="text-[11px] text-amber-700 mt-1">
                    Mengubah nama kelas otomatis memperbarui kelas siswa &amp; wali kelas yang sebelumnya berada di &ldquo;{editingRow.name}&rdquo;.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tingkat
                  </label>
                  <select
                    value={formLevel}
                    onChange={(e) => setFormLevel(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="X">Kelas X</option>
                    <option value="XI">Kelas XI</option>
                    <option value="XII">Kelas XII</option>
                    <option value="Lainnya">Lainnya / Alumni</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tahun Ajaran
                  </label>
                  <input
                    type="text"
                    value={formAcademicYear}
                    onChange={(e) => setFormAcademicYear(e.target.value)}
                    placeholder="2025/2026"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Wali Kelas (Dapat Diubah Kapan Saja)
                </label>
                <select
                  value={formWalasUserId}
                  onChange={(e) => setFormWalasUserId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">-- Belum Ada Wali Kelas --</option>
                  {staffOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role === 'walas' ? 'Walas' : u.role.replace('_', ' ')}
                      {u.assignedClassId && u.assignedClassId !== editingRow?.name
                        ? ` · Saat ini: ${u.assignedClassId}`
                        : ''}
                      )
                    </option>
                  ))}
                  <option value="__custom__">+ Ketik Nama Guru Secara Manual</option>
                </select>
                {formWalasUserId === '__custom__' && (
                  <input
                    type="text"
                    value={formCustomWalasName}
                    onChange={(e) => setFormCustomWalasName(e.target.value)}
                    placeholder="Masukkan nama wali kelas..."
                    className="mt-2 w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan Kelas (Opsional)
                </label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Contoh: Kelas Tahfidz Putra / Rombel IPA"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan Kelas'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Quick Change Wali Kelas */}
      {walasEditClass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-teal-50">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-teal-700" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Ubah Wali Kelas — Kelas {walasEditClass.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWalasEditClass(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmChangeWalas} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Pilih guru/admin dari daftar akun portal atau ketik manual nama wali kelas baru. Akun yang dipilih akan otomatis terhubung ke kelas <b>{walasEditClass.name}</b>.
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih Wali Kelas Baru
                </label>
                <select
                  value={walasSelectUserId}
                  onChange={(e) => setWalasSelectUserId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold focus:ring-2 focus:ring-teal-500"
                >
                  <option value="">-- Kosongkan Wali Kelas --</option>
                  {staffOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role === 'walas' ? 'Walas' : u.role.replace('_', ' ')}
                      {u.assignedClassId && u.assignedClassId !== walasEditClass.name
                        ? ` · Sebelumnya: ${u.assignedClassId}`
                        : ''}
                      )
                    </option>
                  ))}
                  <option value="__custom__">+ Ketik Nama Wali Kelas Manual</option>
                </select>
                {walasSelectUserId === '__custom__' && (
                  <input
                    type="text"
                    value={walasCustomInput}
                    onChange={(e) => setWalasCustomInput(e.target.value)}
                    placeholder="Nama wali kelas..."
                    className="mt-2 w-full px-3 py-2 bg-white border border-teal-300 rounded-xl text-sm focus:ring-2 focus:ring-teal-500"
                    required
                  />
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setWalasEditClass(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan Wali Kelas'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Luluskan Siswa Kelas */}
      {graduatingClassName && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-indigo-50">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-indigo-700" />
                <h3 className="font-bold text-indigo-950 text-sm">
                  Tandai Siswa Lulus — Kelas {graduatingClassName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGraduatingClassName(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmGraduate} className="p-5 space-y-4 overflow-y-auto">
              <p className="text-xs text-slate-600 leading-relaxed">
                Siswa yang ditandai <b>Lulus</b> akan memiliki keterangan alumni di data master dan otomatis dikecualikan dari absensi harian aktif, sementara riwayat &amp; transkrip kehadirannya tetap tersimpan.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tahun Lulus *
                  </label>
                  <input
                    type="text"
                    value={gradYear}
                    onChange={(e) => setGradYear(e.target.value)}
                    placeholder="Contoh: 2026"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keterangan Kelulusan
                  </label>
                  <input
                    type="text"
                    value={gradNote}
                    onChange={(e) => setGradNote(e.target.value)}
                    placeholder="Contoh: Lulus Angkatan 2026"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Pilih Siswa ({selectedGradIds.size}/{graduatingClassStudents.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedGradIds.size === graduatingClassStudents.length) {
                        setSelectedGradIds(new Set());
                      } else {
                        setSelectedGradIds(new Set(graduatingClassStudents.map((s) => s.id)));
                      }
                    }}
                    className="text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                  >
                    {selectedGradIds.size === graduatingClassStudents.length
                      ? 'Kosongkan Semua'
                      : 'Pilih Semua'}
                  </button>
                </div>

                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {graduatingClassStudents.map((st) => {
                    const checked = selectedGradIds.has(st.id);
                    return (
                      <label
                        key={st.id}
                        className="flex items-center gap-2.5 px-3 py-2 hover:bg-slate-50 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = new Set(selectedGradIds);
                            if (next.has(st.id)) next.delete(st.id);
                            else next.add(st.id);
                            setSelectedGradIds(next);
                          }}
                          className="w-4 h-4 accent-indigo-600 rounded"
                        />
                        <span className="font-mono text-slate-400 text-[11px]">{st.nis}</span>
                        <span className="font-semibold text-slate-800">{st.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setGraduatingClassName(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving || selectedGradIds.size === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>
                    {isSaving
                      ? 'Memproses...'
                      : `Tandai Lulus (${selectedGradIds.size} Siswa)`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal Naikkan Kelas */}
      {isPromoteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="relative w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-amber-50">
              <div className="flex items-center gap-2">
                <ArrowUpCircle className="w-5 h-5 text-amber-600" />
                <div>
                  <h3 className="font-bold text-amber-950 text-sm">
                    Naikkan Kelas Siswa Secara Massal
                  </h3>
                  <p className="text-[11px] text-amber-700">
                    Pindahkan siswa aktif ke tingkat kelas berikutnya secara serentak.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPromoteOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPromote} className="p-5 space-y-4 overflow-y-auto">
              {promoteError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{promoteError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dari Kelas Asal *
                  </label>
                  <select
                    value={promoteSourceClass}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPromoteSourceClass(val);
                      setupPromotionTarget(val);
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-amber-500"
                  >
                    {mergedClasses.map((c) => (
                      <option key={c.id} value={c.name}>
                        Kelas {c.name} ({c.activeCount} aktif)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mode Kelas Tujuan *
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setPromoteTargetMode('existing')}
                      className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                        promoteTargetMode === 'existing'
                          ? 'bg-white text-emerald-800 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Kelas Ada
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromoteTargetMode('new')}
                      className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                        promoteTargetMode === 'new'
                          ? 'bg-white text-amber-800 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Buat Baru
                    </button>
                  </div>
                </div>
              </div>

              {promoteTargetMode === 'existing' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pilih Kelas Tujuan *
                  </label>
                  <select
                    value={promoteTargetExisting}
                    onChange={(e) => setPromoteTargetExisting(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="">-- Pilih Kelas Tujuan --</option>
                    {mergedClasses
                      .filter((c) => c.name !== promoteSourceClass)
                      .map((c) => (
                        <option key={c.id} value={c.name}>
                          Kelas {c.name} (Tingkat {c.level} · {c.activeCount} siswa)
                        </option>
                      ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-amber-50/70 border border-amber-200 rounded-xl">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Nama Kelas Baru *
                    </label>
                    <input
                      type="text"
                      value={promoteTargetNewName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPromoteTargetNewName(val);
                        setPromoteTargetLevel(inferLevelFromName(val));
                      }}
                      placeholder="Misal: XI 1"
                      className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-bold focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Tingkat
                    </label>
                    <select
                      value={promoteTargetLevel}
                      onChange={(e) => setPromoteTargetLevel(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-bold"
                    >
                      <option value="X">Kelas X</option>
                      <option value="XI">Kelas XI</option>
                      <option value="XII">Kelas XII</option>
                      <option value="Lainnya">Lainnya</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Tahun Ajaran
                    </label>
                    <input
                      type="text"
                      value={promoteAcademicYear}
                      onChange={(e) => setPromoteAcademicYear(e.target.value)}
                      placeholder="2026/2027"
                      className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700">
                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                  {promoteSourceClass || '-'}
                </span>
                <ArrowRight className="w-4 h-4 text-amber-600" />
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                  {(promoteTargetMode === 'existing'
                    ? promoteTargetExisting
                    : promoteTargetNewName
                  ).trim() || 'Belum dipilih'}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Pilih Siswa yang Naik Kelas ({selectedPromoteIds.size}/
                    {promoteSourceStudents.length})
                  </span>
                  {promoteSourceStudents.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedPromoteIds.size === promoteSourceStudents.length) {
                          setSelectedPromoteIds(new Set());
                        } else {
                          setSelectedPromoteIds(new Set(promoteSourceStudents.map((s) => s.id)));
                        }
                      }}
                      className="text-[11px] font-bold text-amber-700 hover:underline cursor-pointer"
                    >
                      {selectedPromoteIds.size === promoteSourceStudents.length
                        ? 'Kosongkan Semua'
                        : 'Pilih Semua'}
                    </button>
                  )}
                </div>

                {promoteSourceStudents.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                    Tidak ada siswa aktif di kelas ini. Jika semua siswa kelas XII sudah tamat, gunakan tombol &ldquo;Luluskan Siswa&rdquo;.
                  </p>
                ) : (
                  <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {promoteSourceStudents.map((st) => {
                      const checked = selectedPromoteIds.has(st.id);
                      return (
                        <label
                          key={st.id}
                          className="flex items-center gap-2.5 px-3 py-2 hover:bg-slate-50 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = new Set(selectedPromoteIds);
                              if (next.has(st.id)) next.delete(st.id);
                              else next.add(st.id);
                              setSelectedPromoteIds(next);
                            }}
                            className="w-4 h-4 accent-amber-600 rounded"
                          />
                          <span className="font-mono text-slate-400 text-[11px]">{st.nis}</span>
                          <span className="font-semibold text-slate-800">{st.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsPromoteOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving || selectedPromoteIds.size === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  <ArrowUpCircle className="w-4 h-4" />
                  <span>
                    {isSaving
                      ? 'Memproses...'
                      : `Naikkan (${selectedPromoteIds.size} Siswa)`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Kelas */}
      {deleteConfirmRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-rose-100 bg-rose-50">
              <div className="flex items-center gap-2 text-rose-800">
                <AlertTriangle className="w-5 h-5 text-rose-600" />
                <h3 className="font-bold text-sm">Konfirmasi Hapus Kelas</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirmRow(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed">
                {deleteConfirmRow.totalCount > 0 ? (
                  <>
                    Kelas <b>{deleteConfirmRow.name}</b> masih memiliki{' '}
                    <b>{deleteConfirmRow.totalCount} data siswa</b>. Hapus daftar kelas ini dari menu
                    Kelola Kelas? (Data siswa tetap tersimpan sampai kelasnya diubah.)
                  </>
                ) : (
                  <>
                    Hapus Kelas <b>{deleteConfirmRow.name}</b> dari daftar kelas?
                  </>
                )}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmRow(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (deleteConfirmRow.docRecord) {
                      await onDeleteClass(deleteConfirmRow.docRecord);
                      showNotice(`Kelas "${deleteConfirmRow.name}" dihapus dari pengaturan kelas.`);
                    }
                    setDeleteConfirmRow(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Ya, Hapus Kelas</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
