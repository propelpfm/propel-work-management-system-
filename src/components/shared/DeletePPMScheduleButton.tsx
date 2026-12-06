import { useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { getUserSiteIds } from '../../utils/helpers';
import type { PPMSchedule } from '../../types';

export default function DeletePPMScheduleButton({ schedule }: { schedule: PPMSchedule }) {
  const { currentUser, users, deletePPMSchedule } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canDelete = currentUser?.role === 'admin' || currentUser?.role === 'supervisor' || (currentUser?.role === 'facility_manager' && getUserSiteIds(currentUser, users).includes(schedule.siteId));
  if (!canDelete) return null;
  const remove = async () => {
    if (busy || !window.confirm(`Delete "${schedule.title}" from the active PPM plan?\n\nCompleted maintenance history, photos and linked work orders will be retained. Existing work orders will not be cancelled.`)) return;
    setBusy(true);
    setError('');
    try {
      await deletePPMSchedule(schedule.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not delete the PPM schedule. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return <div className="space-y-1">
    <button type="button" className="btn-secondary text-xs text-red-600 w-full" aria-label={`Delete PPM schedule ${schedule.title}`} disabled={busy} onClick={() => void remove()}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}{busy ? 'Deleting…' : 'Delete schedule'}</button>
    {error && <p role="alert" className="text-xs text-red-600 max-w-xs">{error}</p>}
  </div>;
}
