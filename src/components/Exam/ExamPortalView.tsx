import React from 'react';
import {
  ExamAttempt,
  ExamConfig,
  ExamQuestion,
  ExamSubject,
  LetterheadConfig,
  SchoolClass,
  Student,
  StudentAccountRecord,
  StudentPortalConfig,
  Teacher,
  User,
} from '../../types';
import { TeacherExamView } from './TeacherExamView';
import { StudentExamRunner } from './StudentExamRunner';

interface ExamPortalViewProps {
  activeSection?: 'ujian' | 'ujian_soal' | 'ujian_pantau' | 'ujian_rekap' | 'pengaturan_ujian';
  currentUser: User;
  users: User[];
  teachers?: Teacher[];
  examSubjects: ExamSubject[];
  schoolClasses?: SchoolClass[];
  studentAccounts: Record<string, StudentAccountRecord>;
  studentPortalConfig?: StudentPortalConfig;
  questions: ExamQuestion[];
  exams: ExamConfig[];
  attempts: ExamAttempt[];
  students: Student[];
  availableClasses: string[];
  letterhead?: LetterheadConfig;
  onSaveExamSubject: (subject: ExamSubject) => Promise<void>;
  onDeleteExamSubject: (subjectId: string) => Promise<void>;
  onSaveQuestion: (q: ExamQuestion) => Promise<void>;
  onBatchSaveQuestions: (qs: ExamQuestion[], syncExamIds?: string[]) => Promise<void>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onSaveExam: (exam: ExamConfig) => Promise<void>;
  onDeleteExam: (examId: string) => Promise<void>;
  onSaveAttempt: (attempt: ExamAttempt) => Promise<void>;
  onDeleteAttempt: (attemptId: string) => Promise<void>;
  onUpdateUser?: (id: string, data: Partial<User>) => Promise<void> | void;
  onSaveStudentPortalConfig?: (cfg: StudentPortalConfig) => Promise<void> | void;
  onStudentActivityChange?: (detail: string) => void;
}

export function ExamPortalView({
  activeSection = 'ujian',
  currentUser,
  users,
  teachers = [],
  examSubjects,
  schoolClasses = [],
  studentAccounts,
  studentPortalConfig,
  questions,
  exams,
  attempts,
  students,
  availableClasses,
  letterhead,
  onSaveExamSubject,
  onDeleteExamSubject,
  onSaveQuestion,
  onBatchSaveQuestions,
  onDeleteQuestion,
  onSaveExam,
  onDeleteExam,
  onSaveAttempt,
  onDeleteAttempt,
  onUpdateUser,
  onSaveStudentPortalConfig,
  onStudentActivityChange,
}: ExamPortalViewProps) {
  const regularExams = React.useMemo(
    () => exams.filter((ex) => ex.examCategory !== 'remedial'),
    [exams]
  );

  const regularQuestions = React.useMemo(
    () => questions.filter((q) => q.questionCategory !== 'remedial'),
    [questions]
  );

  if (currentUser.role === 'siswa') {
    const student = students.find((s) => s.id === currentUser.studentId) || null;
    return (
      <StudentExamRunner
        currentUser={currentUser}
        student={student}
        exams={regularExams}
        examSubjects={examSubjects}
        schoolClasses={schoolClasses}
        questions={questions}
        attempts={attempts}
        examCategory="reguler"
        onSaveAttempt={onSaveAttempt}
        onActivityChange={onStudentActivityChange}
      />
    );
  }

  return (
    <TeacherExamView
      initialSection={activeSection}
      currentUser={currentUser}
      users={users}
      teachers={teachers}
      examSubjects={examSubjects}
      schoolClasses={schoolClasses}
      studentAccounts={studentAccounts}
      studentPortalConfig={studentPortalConfig}
      questions={regularQuestions}
      exams={regularExams}
      attempts={attempts}
      students={students}
      availableClasses={availableClasses}
      letterhead={letterhead}
      onSaveExamSubject={onSaveExamSubject}
      onDeleteExamSubject={onDeleteExamSubject}
      onSaveQuestion={onSaveQuestion}
      onBatchSaveQuestions={onBatchSaveQuestions}
      onDeleteQuestion={onDeleteQuestion}
      onSaveExam={onSaveExam}
      onDeleteExam={onDeleteExam}
      onSaveAttempt={onSaveAttempt}
      onDeleteAttempt={onDeleteAttempt}
      onUpdateUser={onUpdateUser}
      onSaveStudentPortalConfig={onSaveStudentPortalConfig}
    />
  );
}
