/** Text from elsewhere, for the user to read whole: invisible or direction-changing characters are made visible. */
export const visible = (value: string) => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu, '\uFFFD').replace(/ {3,}/g, (gap) => '\u00B7'.repeat(gap.length));
/** The same from a project file, for a question to the user, and not too long. */
export const showable = (value: string) => {
  const all = visible(value);
  // The end of an address says which file it is: what is left out is the middle, and it is said (#268).
  return all.length <= 2000 ? all : `${all.slice(0, 1000)} [… ${all.length - 1900} characters left out …] ${all.slice(-900)}`;
};
