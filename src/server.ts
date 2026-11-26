import 'dotenv/config';
import express from 'express';
import { runAutonomousBuild } from './agent';

const app = express();
app.use(express.json());

const PORT = Number(process.env.PORT || 4000);

const htmlPage = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Autonomous Next.js Builder</title>
  <style>
    :root {
      --bg: #050811;
      --card: rgba(13, 19, 34, 0.78);
      --input: rgba(20, 29, 50, 0.88);
      --border: rgba(148, 163, 184, 0.16);
      --text: #f8fafc;
      --muted: #94a3b8;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      min-height: 100vh;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      color: var(--text);
      background-color: var(--bg);
      background-image:
        radial-gradient(circle at 20% 10%, rgba(16, 185, 129, 0.22), transparent 42%),
        radial-gradient(circle at 85% 18%, rgba(56, 189, 248, 0.16), transparent 45%),
        radial-gradient(circle at 50% 90%, rgba(99, 102, 241, 0.16), transparent 50%),
        linear-gradient(to right, rgba(148, 163, 184, 0.045) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(148, 163, 184, 0.045) 1px, transparent 1px);
      background-size: 100% 100%, 100% 100%, 100% 100%, 32px 32px, 32px 32px;
      padding: 36px 18px 60px;
    }

    .wrap {
      max-width: 900px;
      margin: 0 auto;
    }

    .top-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 12px;
      color: #6ee7b7;
      background: rgba(16, 185, 129, 0.12);
      border: 1px solid rgba(16, 185, 129, 0.28);
      margin-bottom: 12px;
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #10b981;
      box-shadow: 0 0 12px #10b981;
    }

    h1 {
      font-size: clamp(26px, 4vw, 36px);
      font-weight: 700;
      letter-spacing: -0.03em;
    }

    .desc {
      margin-top: 6px;
      color: var(--muted);
      font-size: 14px;
    }

    .panel {
      margin-top: 22px;
      background: var(--card);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 20px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
    }

    textarea {
      width: 100%;
      min-height: 112px;
      resize: vertical;
      border-radius: 14px;
      border: 1px solid var(--border);
      background: var(--input);
      color: var(--text);
      padding: 14px 16px;
      font-size: 14px;
      line-height: 1.55;
      outline: none;
      transition: border-color 0.2s, box-shadow 0.2s;
    }

    textarea:focus {
      border-color: rgba(16, 185, 129, 0.6);
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.16);
    }

    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }

    .chip {
      background: rgba(30, 41, 59, 0.72);
      color: #cbd5e1;
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 12px;
      cursor: pointer;
      transition: 0.15s ease;
    }

    .chip:hover {
      background: rgba(51, 65, 85, 0.85);
      border-color: rgba(148, 163, 184, 0.35);
      color: #fff;
    }

    .bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 16px;
    }

    .status-text {
      font-size: 13px;
      color: var(--muted);
    }

    .btn {
      background: linear-gradient(135deg, #10b981, #059669);
      color: #fff;
      border: none;
      border-radius: 12px;
      padding: 11px 22px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 10px 26px rgba(16, 185, 129, 0.3);
      transition: transform 0.15s ease, opacity 0.15s ease;
    }

    .btn:hover:not(:disabled) {
      transform: translateY(-1px);
    }

    .btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .log-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
      color: var(--muted);
      font-size: 13px;
    }

    .logs {
      min-height: 250px;
      max-height: 440px;
      overflow-y: auto;
      background: #04070e;
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px 16px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12.5px;
      line-height: 1.65;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .err { color: #f87171; }
    .ok { color: #34d399; }
    .step { color: #38bdf8; }
    .file { color: #c084fc; }
    .info { color: #94a3b8; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top-pill"><span class="dot"></span> Next.js + Gemini Autonomous Agent</div>
    <h1>Autonomous Next.js Builder</h1>
    <p class="desc">Генерирует приложение, проверяет сборку через <code>npm run build</code> и сам чинит ошибки</p>

    <div class="panel">
      <textarea id="prompt" placeholder="Например: Сделай минималистичный трекер задач с фильтрами Все / Активные / Готово и тёмной темой"></textarea>

      <div class="chips">
        <button type="button" class="chip" data-p="Сделай тёмный дашборд трекера задач с добавлением, отметкой выполнения и фильтрами Все / Активные / Готово">Трекер задач</button>
        <button type="button" class="chip" data-p="Сделай калькулятор стоимости тарифов с переключателем месяц/год и тёмным дизайном">Тарифы</button>
        <button type="button" class="chip" data-p="Сделай быстрый заметник с поиском и сохранением в localStorage">Заметки</button>
      </div>

      <div class="bar">
        <span id="statusText" class="status-text">Готов к работе</span>
        <button id="runBtn" class="btn">Собрать проект</button>
      </div>
    </div>

    <div class="panel">
      <div class="log-top">
        <span>Логи сборки</span>
        <button id="clearBtn" class="chip" style="padding: 3px 10px;">Очистить</button>
      </div>
      <div id="logs" class="logs"></div>
    </div>
  </div>

  <script>
    const promptEl = document.getElementById('prompt');
    const logsEl = document.getElementById('logs');
    const statusEl = document.getElementById('statusText');
    const runBtn = document.getElementById('runBtn');

    document.querySelectorAll('.chip[data-p]').forEach((chip) => {
      chip.addEventListener('click', () => {
        promptEl.value = chip.getAttribute('data-p') || '';
      });
    });

    document.getElementById('clearBtn').addEventListener('click', () => {
      logsEl.innerHTML = '';
    });

    function addLine(type, message) {
      const line = document.createElement('div');
      if (type === 'error' || type === 'build_err' || type === 'deploy_err') line.className = 'err';
      else if (type === 'build_ok' || type === 'done' || type === 'deployed') line.className = 'ok';
      else if (type === 'step' || type === 'build') line.className = 'step';
      else if (type === 'file') line.className = 'file';
      else line.className = 'info';
      line.textContent = '[' + type + '] ' + message;
      logsEl.appendChild(line);
      logsEl.scrollTop = logsEl.scrollHeight;
    }

    runBtn.addEventListener('click', async () => {
      const prompt = promptEl.value.trim();
      if (!prompt) return;

      runBtn.disabled = true;
      statusEl.textContent = 'Выполняется...';
      logsEl.innerHTML = '';

      try {
        const res = await fetch('/api/build', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: prompt })
        });

        const reader = res.body ? res.body.getReader() : null;
        const decoder = new TextDecoder();
        let buffer = '';

        while (reader) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buffer += decoder.decode(chunk.value, { stream: true });
          const parts = buffer.split(String.fromCharCode(10, 10));
          buffer = parts.pop() || '';

          for (let i = 0; i < parts.length; i++) {
            const lines = parts[i].split(String.fromCharCode(10));
            for (let j = 0; j < lines.length; j++) {
              const line = lines[j];
              if (line.indexOf('data: ') === 0) {
                try {
                  const ev = JSON.parse(line.slice(6));
                  addLine(ev.type || 'info', ev.message || '');
                } catch (_) {}
              }
            }
          }
        }
        statusEl.textContent = 'Завершено';
      } catch (e) {
        addLine('error', (e && e.message) ? e.message : 'Ошибка соединения');
        statusEl.textContent = 'Ошибка';
      } finally {
        runBtn.disabled = false;
      }
    });
  </script>
</body>
</html>`;

app.get('/', (_req, res) => {
  res.type('html').send(htmlPage);
});

app.post('/api/build', async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) {
    res.status(400).json({ error: 'Пустой запрос' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (payload: unknown) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const jobId = `job-${Date.now()}`;
    const result = await runAutonomousBuild(jobId, prompt, (ev) => sendEvent(ev));
    sendEvent({ type: 'done', message: `Готово! Папка: ${result.workspaceDir}`, data: result });
  } catch (err: any) {
    sendEvent({ type: 'error', message: err?.message || String(err) });
  } finally {
    res.end();
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});