/** Text from a project file, for a question to the user: invisible or direction-changing characters are made visible. */
export const showable = (value: string) => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu, '\uFFFD').replace(/ {3,}/g, (gap) => '\u00B7'.repeat(gap.length)).slice(0, 2000);
