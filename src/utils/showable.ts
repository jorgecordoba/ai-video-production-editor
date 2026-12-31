/** Text from elsewhere, for the user to read whole: invisible or direction-changing characters are made visible. */
export const visible = (value: string) => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu, '\uFFFD').replace(/ {3,}/g, (gap) => '\u00B7'.repeat(gap.length));
/** The same from a project file, for a question to the user, and not too long. */
export const showable = (value: string) => visible(value).slice(0, 2000);
