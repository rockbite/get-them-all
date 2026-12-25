export interface ManagerBadge {
  title: string;
  icon?: string;
  effects?: readonly string[];
}

export function managerAssignment(badge: ManagerBadge) {
  return [badge.title, ...(badge.effects ?? [])].join(' · ');
}
