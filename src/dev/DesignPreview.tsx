/**
 * Development only: opens the signed-in screens with sample data and no
 * sign-in, so every page can be looked at. Visit /?preview=overview (or
 * documents, career, profile, interview, admin). Never included in a build.
 */
import { useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { Overview } from '@/components/dashboard/Overview';
import { DocumentEditor } from '@/components/workspace/DocumentEditor';
import { CareerVault } from '@/components/profile/CareerVault';
import { ProfileEditor } from '@/components/profile/ProfileEditor';
import { InterviewPrep } from '@/components/interview/InterviewPrep';
import { AdminPanel } from '@/components/admin/AdminPanel';
import type { UserProfile } from '@/types';

const profile = {
  uid: 'preview-user', displayName: 'Aisyah Rahman', email: 'aisyah@example.com', phone: '+60 12-345 6789',
  address: 'Johor Bahru, Malaysia', linkedin: 'https://linkedin.com/in/aisyah', professionalSummary: 'Logistics executive with six years of experience in warehouse operations and supply chain planning.',
  experience: [
    { id: 'e1', company: 'Kargo Pantas Sdn Bhd', position: 'Logistics Executive', startDate: '2021-03', endDate: '', isCurrent: true, description: 'Coordinated daily shipments\nCut picking errors by 18%' },
    { id: 'e2', company: 'Port Klang Berhad', position: 'Logistics Assistant', startDate: '2018-03', endDate: '2021-02', isCurrent: false, description: 'Handled customs paperwork' },
  ],
  education: [{ id: 'd1', school: 'Universiti Malaya', degree: 'Bachelor of Business Administration', field: 'Business', startDate: '2014-01', endDate: '2018-01', isCurrent: false }],
  skills: ['SAP MM', 'Warehouse management', 'Power BI', 'Forklift licence'], references: [], languages: [{ id: 'l1', name: 'English', proficiency: 'Fluent' }],
  plan: 'freeTrial', isAdmin: true, role: 'moderator', createdAt: new Date(), updatedAt: new Date(),
} as unknown as UserProfile;

export default function DesignPreview() {
  const initial = new URLSearchParams(window.location.search).get('preview') || 'overview';
  const [tab, setTab] = useState(initial === '1' ? 'overview' : initial);
  const page = () => {
    switch (tab) {
      case 'documents': return <DocumentEditor profile={profile} />;
      case 'career': return <CareerVault profile={profile} setActiveTab={setTab} />;
      case 'profile': return <ProfileEditor profile={profile} />;
      case 'interview': return <InterviewPrep profile={profile} />;
      case 'admin': return <AdminPanel profile={profile} />;
      default: return <Overview profile={profile} setActiveTab={setTab} />;
    }
  };
  return <AppShell user={{ displayName: profile.displayName, photoURL: null }} profile={profile} activeTab={tab} setActiveTab={setTab} onLogout={() => {}}>{page()}</AppShell>;
}
