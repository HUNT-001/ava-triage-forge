// Finding types that come from a JUnit or JSON test report, not from AVA's
// comparator. Browser-safe, so the UI can import it without the triage code.
export const isGenericType = (type) => /^TEST(FAIL|ERROR)$/.test(String(type || ''));
