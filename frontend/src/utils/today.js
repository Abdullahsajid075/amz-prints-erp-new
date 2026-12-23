const pakistanDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** YYYY-MM-DD in Pakistan. `toISOString()` gives yesterday between midnight and 5 AM. */
export const todayKey = (at = new Date()) => pakistanDate.format(at);
