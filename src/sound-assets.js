export const soundExtensions = [".wav", ".mp3", ".ogg"];
export const soundFile = /\.(wav|mp3|ogg)$/i;
export const gameplaySound =
  /^(?:(?:normal-|soft-|drum-)?hit(?:normal|whistle|finish|clap)\d*|combobreak|comboburst(?:-\d+)?|applause)$/;

export function soundPath(name) {
  return name
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .replace(/\\/g, "/")
    .replace(/^(?:\.\/)+/, "")
    .toLowerCase();
}

export function findSound(files, name) {
  const path = soundPath(name);
  const stem = path.replace(soundFile, "");
  return (
    files.get(path) ||
    soundExtensions
      .map((extension) => files.get(stem + extension))
      .find(Boolean)
  );
}
