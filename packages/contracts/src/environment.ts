const names =
  /^(?:APPDATA|LOCALAPPDATA|USERPROFILE|HOME|PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMDATA|LANG)$/i;

/** The variables a vendor's command-line tool needs to run, without the app's own secrets. */
export const toolEnvironment = (env: Record<string, string | undefined>, extra?: RegExp) =>
  Object.fromEntries(Object.entries(env).filter(([name]) => names.test(name) || extra?.test(name)));
