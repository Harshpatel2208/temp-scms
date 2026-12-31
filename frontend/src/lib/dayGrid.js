export const periodsOnDay = (config, day) => !config.workingDays.includes(day) ? 0 :
  (config.dailyPeriods?.[day] ?? (day===6 ? Math.min(4,config.periodsPerDay) : config.periodsPerDay));
