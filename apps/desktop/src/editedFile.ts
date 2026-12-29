// The room's log says "edited src/a.ts" or "wrote src/a.ts" for files, but also "wrote a note: ..." and "wrote the project tour", which are no files.
export const editedFile = (text: string): string | undefined => {
  const path = text.match(/^(?:edited|wrote) (\S.*)$/s)?.[1];
  return path && !/^(a note: |the project tour$)/.test(path) ? path : undefined;
};
