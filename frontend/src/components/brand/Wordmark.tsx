export const WORDMARK_LAST_R_MAIN_PATH =
  "M316 2H394L415 23V60L394 81H359V58H386V26H345V114H316Z";
export const WORDMARK_LAST_R_LEG_PATH = "M359 88H396L421 114H383Z";

export function Wordmark() {
  return (
    <svg className="retr-wordmark" role="img" aria-label="ReTR" viewBox="0 0 422 116" fill="currentColor">
      <path d="M0 2H78L99 23V60L78 81H43V58H70V26H29V114H0Z" />
      <path d="M43 88H80L105 114H67Z" />
      <path fillRule="evenodd" d="M106 46L122 30H181L197 46V80H133V94H196V114H122L106 98ZM133 51V63H170V51Z" />
      <path d="M201 2H311V28H271V114H241V28H201Z" />
      <path d={WORDMARK_LAST_R_MAIN_PATH} />
      <path fill="var(--wordmark-accent, var(--primary-solid))" d={WORDMARK_LAST_R_LEG_PATH} />
    </svg>
  );
}
