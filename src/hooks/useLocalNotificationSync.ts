/**
 * Keeps the phone's alarms equal to what the server says is waiting. It lives in the tabs'
 * layout, so it runs whichever tab is open, and it reads the same cached lists they do.
 */

import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { getLife } from '@/lib/api/life';
import { getMe } from '@/lib/api/me';
import { listSchedules } from '@/lib/api/schedules';
import { applyPlan, planNotifications } from '@/lib/localNotifications';
import { getPushUnavailableReason } from '@/lib/pushNotifications';
import { queryKeys } from '@/lib/query';

const SCHEDULE_PAGE = 100;

export function useLocalNotificationSync(enabled: boolean) {
  const life = useQuery({ queryKey: queryKeys.life, queryFn: ({ signal }) => getLife(signal), enabled });
  const schedules = useQuery({
    queryKey: queryKeys.schedules,
    queryFn: ({ signal }) => listSchedules({ limit: SCHEDULE_PAGE }, signal),
    enabled,
  });
  const me = useQuery({ queryKey: queryKeys.me, queryFn: ({ signal }) => getMe(signal), enabled });

  const planned = useMemo(() => {
    if (!me.data || !life.data) return null;
    return planNotifications({
      life: life.data,
      schedules: schedules.data?.items ?? [],
      notificationsOn: me.data.notifications_enabled,
      remindersOn: me.data.reminders_enabled,
      pushWorks: getPushUnavailableReason() === null,
      now: new Date(),
    });
  }, [life.data, schedules.data, me.data]);

  useEffect(() => {
    if (planned) void applyPlan(planned, { ask: true });
  }, [planned]);
}
