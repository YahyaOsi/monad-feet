// Fixture-only stand-in for @/context/UserContext. Synthetic user id 1; no session,
// wallet, or network identity. Only the modal's `user?.id` is read.
export function useUser() {
  return { user: { id: 1, username: "fixture" } };
}
