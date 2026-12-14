export let preferredTimezone: string | null = null;
export let firstDayOfWeek = 6;
export let carryForwardDefault = false;
export function setPreferences(settings: {
  timezone: string | null;
  firstDayOfWeek: number;
  budget: { carryForward: boolean };
}) {
  preferredTimezone = settings.timezone;
  firstDayOfWeek = settings.firstDayOfWeek;
  carryForwardDefault = settings.budget.carryForward;
}
