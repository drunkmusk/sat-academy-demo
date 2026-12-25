/** Today as YYYY-MM-DD in Yerevan, the academy's own calendar (the server uses the same). */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yerevan" }).format(new Date());
