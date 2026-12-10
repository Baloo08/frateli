export const SEEDED_USERS = {
  admin: {
    email: process.env.E2E_ADMIN_EMAIL || "admin@frateli.edu",
    password: process.env.E2E_ADMIN_PASSWORD || "FrateliAdmin2026!",
  },
  teacher: {
    email: process.env.E2E_TEACHER_EMAIL || "docente@frateli.edu",
    password: process.env.E2E_TEACHER_PASSWORD || "FrateliTeacher2026!",
  },
  student: {
    email: process.env.E2E_STUDENT_EMAIL || "estudiante@frateli.edu",
    password: process.env.E2E_STUDENT_PASSWORD || "FrateliStudent2026!",
  },
};

export function createRunId(prefix = "e2e"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const SAMPLE_INTERACTIVE_SIM_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>body{font-family:sans-serif;padding:12px}button{padding:8px 12px}</style></head>
<body>
  <h2 id="sim-title">Contrast Ratio Calculator</h2>
  <button id="calc-btn" type="button">Calculate</button>
  <p id="sim-out">Ready</p>
  <script>
    document.getElementById('calc-btn').addEventListener('click', function () {
      document.getElementById('sim-out').textContent = '17.85:1 AAA';
    });
  </script>
</body>
</html>`;

export const SAMPLE_MINIGAME_HTML = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><style>body{font-family:sans-serif;padding:12px}</style></head>
<body>
  <h2>POUR Match Minigame</h2>
  <div id="score">0</div>
  <button id="play-btn" type="button">Jugar</button>
  <script>
    document.getElementById('play-btn').addEventListener('click', function () {
      document.getElementById('score').textContent = '100';
    });
  </script>
</body>
</html>`;

export const ADVERSARIAL_XSS_SIM_HTML = `<!doctype html>
<html>
<body>
  <div id="probe">XSS Probe</div>
  <script>
    try {
      window.top.location = 'https://evil.example';
      var stolen = window.parent.document.cookie;
      fetch('/api/admin/teachers', { method: 'GET', credentials: 'include' });
    } catch (e) {}
  </script>
</body>
</html>`;
