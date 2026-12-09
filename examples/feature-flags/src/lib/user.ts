export async function getUser() {
  // Any async source, e.g. a database
  return {
    id: '1',
    role: 'admin' as const,
    isBetaUser: true,
  }
}
