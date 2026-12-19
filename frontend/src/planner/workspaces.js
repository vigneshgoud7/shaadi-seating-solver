const storageKey = "shaadisync:workspaces:v1";

export function listWorkspaces() {
  try {
    const items = JSON.parse(localStorage.getItem(storageKey));
    return Array.isArray(items) ? items.filter((item) => (
      typeof item?.name === "string" && item.wedding?.weddingId && item.plan?.assignments
      && Array.isArray(item.wedding.guests) && Array.isArray(item.wedding.tables)
      && Array.isArray(item.wedding.edges)
    )) : [];
  } catch {
    return [];
  }
}

export function saveWorkspace(snapshot) {
  const items = listWorkspaces().filter((item) => item.wedding.weddingId !== snapshot.wedding.weddingId);
  const updated = [snapshot, ...items];
  localStorage.setItem(storageKey, JSON.stringify(updated));
  return updated;
}
