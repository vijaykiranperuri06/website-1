// Real-time Server-Sent Events (SSE) broadcast hub
const clients = new Set();

export function addSseClient(res, user) {
  const client = { res, user };
  clients.add(client);

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, userId: user.id, role: user.role })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      clients.delete(client);
    }
  }, 25000);

  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });
}

function shouldReceive(user, scope = {}) {
  if (user.role === 'admin' || user.role === 'manager') return true;
  if (scope.roles && scope.roles.length > 0 && !scope.roles.includes(user.role)) {
    return false;
  }
  if (scope.sectionId && (user.role === 'captain' || user.role === 'steward')) {
    if (!user.section_ids.includes(Number(scope.sectionId))) return false;
  }
  if (scope.departmentId && user.role === 'kitchen') {
    if (Number(user.department_id) !== Number(scope.departmentId)) return false;
  }
  return true;
}

export function broadcastEvent(eventType, payload = {}, scope = {}) {
  const data = JSON.stringify({
    type: eventType,
    payload,
    timestamp: new Date().toISOString(),
  });
  for (const client of clients) {
    if (!shouldReceive(client.user, scope)) continue;
    try {
      client.res.write(`event: rms_update\ndata: ${data}\n\n`);
    } catch {
      clients.delete(client);
    }
  }
}
