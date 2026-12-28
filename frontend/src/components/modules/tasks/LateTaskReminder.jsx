import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { taskRemindersAPI } from '@/services/api';
import { dueInfo } from '@/utils/lab';
import { newlyLate } from '@/utils/lateTasks';
import { todayKey } from '@/utils/today';

const EVERY = 60_000;
const keyFor = (userId) => `amz_late_tasks_${userId}`;

function readSeen(userId) {
  try { return JSON.parse(window.localStorage.getItem(keyFor(userId))) || {}; } catch { return {}; }
}

const describe = (task) => `${task.title}: ${task.assigneeName || 'not given to anyone'}, ${dueInfo(task.deadline, todayKey()).text.toLowerCase()}`;

/** Tells an admin, on whatever screen they are, when the deadline of a task passes. Once for each deadline on this device. */
export default function LateTaskReminder({ userId }) {
  const navigate = useNavigate();
  useEffect(() => {
    let stopped = false;
    const look = async () => {
      if (document.hidden) return;
      try {
        const { data } = await taskRemindersAPI.late();
        if (stopped || !Array.isArray(data)) return;
        const { news, seen } = newlyLate(data, readSeen(userId));
        try { window.localStorage.setItem(keyFor(userId), JSON.stringify(seen)); } catch { /* shown again next time */ }
        if (!news.length) return;
        const more = news.length > 3 ? `\nand ${news.length - 3} more` : '';
        toast.error(`Deadline passed, work not done\n${news.slice(0, 3).map(describe).join('\n')}${more}`, {
          id: 'late-tasks',
          duration: Infinity,
          className: 'whitespace-pre-line',
          action: { label: 'Open', onClick: () => navigate('/tasks?deadline=overdue') },
        });
      } catch { /* asked again in a minute */ }
    };
    void look();
    const timer = window.setInterval(look, EVERY);
    document.addEventListener('visibilitychange', look);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [userId, navigate]);
  return null;
}
