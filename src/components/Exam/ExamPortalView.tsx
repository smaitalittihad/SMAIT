import React from 'react';
import {
  ExamAttempt,
  ExamConfig,
  ExamQuestion,
  ExamSubject,
  LetterheadConfig,
  Student,
  StudentAccountRecord,
  User,
} from '../../types';
import { TeacherExamView } from './TeacherExamView';
import { StudentExamRunner } from './StudentExamRunner';

interface ExamPortalViewProps {
  activeSection?: 'ujian' | 'ujian_soal' | 'ujian_pantau';
  currentUser: User;
  users: User[];
  examSubjects: ExamSubject[];
  studentAccounts: Record<string, StudentAccountRecord>;
  questions: ExamQuestion[];
  exams: ExamConfig[];
  attempts: ExamAttempt[];
  students: Student[];
  availableClasses: string[];
  letterhead?: LetterheadConfig;
  onSaveExamSubject: (subject: ExamSubject) => Promise<void>;
  onDeleteExamSubject: (subjectId: string) => Promise<void>;
  onSaveQuestion: (q: ExamQuestion) => Promise<void>;
  onBatchSaveQuestions: (qs: ExamQuestion[]) => Promise<void>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onSaveExam: (exam: ExamConfig) => Promise<void>;
  onDeleteExam: (examId: string) => Promise<void>;
  onSaveAttempt: (attempt: ExamAttempt) => Promise<void>;
  onDeleteAttempt: (attemptId: string) => Promise<void>;
}

export function ExamPortalView({
  activeSection = 'ujian',
  currentUser,
  users,
  examSubjects,
  studentAccounts,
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
}: ExamPortalViewProps) {
  if (currentUser.role === 'siswa') {
    const student = students.find((s) => s.id === currentUser.studentId) || null;
    return (
      <StudentExamRunner
        currentUser={currentUser}
        student={student}
        exams={exams}
        examSubjects={examSubjects}
        questions={questions}
        attempts={attempts}
        onSaveAttempt={onSaveAttempt}
      />
    );
  }

  return (
    <TeacherExamView
      initialSection={activeSection}
      currentUser={currentUser}
      users={users}
      examSubjects={examSubjects}
      studentAccounts={studentAccounts}
      questions={questions}
      exams={exams}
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
    />
  );
}
