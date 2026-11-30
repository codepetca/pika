'use client'

import { createContext, useContext, type ReactNode } from 'react'

const StudentIdContext = createContext<string | null>(null)

export function StudentSessionProvider({ studentId, children }: { studentId: string; children: ReactNode }) {
  return <StudentIdContext.Provider value={studentId}>{children}</StudentIdContext.Provider>
}

export function useStudentSessionId() {
  const studentId = useContext(StudentIdContext)
  if (!studentId) throw new Error('StudentSessionProvider is required')
  return studentId
}
