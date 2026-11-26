import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { GoogleGenAI, Type, Schema } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
});

export type LogEvent = {
  type: string;
  message: string;
  data?: unknown;
};

const actionSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    thought: { type: Type.STRING, description: 'Краткое объяснение следующего шага' },
    action: {
      type: Type.STRING,
      enum: ['write_file', 'run_build', 'finish'],
      description: 'Записать файл, проверить сборку или завершить работу',
    },
    filePath: { type: Type.STRING, description: 'Относительный путь к файлу в проекте Next.js' },
    content: { type: Type.STRING, description: 'Полный код файла' },
  },
  required: ['thought', 'action'],
};

const MODELS_FALLBACK = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];

async function generateWithRetry(
  prompt: string,
  onLog: (event: LogEvent) => void
): Promise<string> {
  for (const model of MODELS_FALLBACK) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: actionSchema,
            temperature: 0.2,
            maxOutputTokens: 16384,
          },
        });
        return response.text || '{}';
      } catch (err: any) {
        const msg = String(err?.message || err);
        const isTransient =
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED');

        if (isTransient && attempt < 3) {
          const waitMs = attempt * 2000;
          onLog({
            type: 'status',
            message: `Модель ${model} перегружена (попытка ${attempt}/3), жду ${waitMs / 1000}с...`,
          });
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }

        if (isTransient) {
          onLog({
            type: 'status',
            message: `Переключаюсь с ${model} на следующую модель...`,
          });
          break;
        }

        throw err;
      }
    }
  }
  throw new Error('Все модели временно недоступны. Попробуй через минуту.');
}

export async function runAutonomousBuild(
  jobId: string,
  userPrompt: string,
  onLog: (event: LogEvent) => void
): Promise<{ workspaceDir: string; deployUrl: string | null; files: string[] }> {
  const rootDir = path.resolve(__dirname, '../../');
  const templateDir = path.join(rootDir, 'base-template');
  const workspaceDir = path.join(rootDir, 'workspaces', jobId);

  onLog({ type: 'status', message: 'Клонирую шаблон Next.js...' });
  fs.mkdirSync(path.dirname(workspaceDir), { recursive: true });
  fs.cpSync(templateDir, workspaceDir, {
    recursive: true,
    filter: (src) => !src.includes('node_modules') && !src.includes('.next'),
  });

  const templateModules = path.join(templateDir, 'node_modules');
  const workspaceModules = path.join(workspaceDir, 'node_modules');
  if (fs.existsSync(templateModules) && !fs.existsSync(workspaceModules)) {
    fs.symlinkSync(templateModules, workspaceModules, 'junction');
  }

  const systemInstruction = `Ты Senior Full-Stack разработчик. Создай рабочее веб-приложение на Next.js (App Router, src/app/page.tsx) + Tailwind CSS по запросу пользователя.
Правила:
1. Пиши чистый, лаконичный и рабочий код без лишней воды и без TODO.
2. Не делай гигантских простыней — держи код аккуратным и компактным.
3. После записи или правки файлов вызывай action: "run_build", чтобы проверить сборку.
4. Если сборка упала с ошибкой — исправь нужный файл через "write_file" и снова запусти "run_build".
5. Вызывай "finish" ТОЛЬКО после успешного "run_build".`;

  const history: string[] = [`Задача: ${userPrompt}`];
  const createdFiles = new Set<string>(['src/app/page.tsx']);
  let buildPassed = false;

  for (let step = 1; step <= 10; step++) {
    onLog({ type: 'step', message: `Шаг ${step}/10: агент думает...` });

    const rawText = await generateWithRetry(
      `${systemInstruction}\n\nИстория:\n${history.join('\n---\n')}`,
      onLog
    );

    let decision: any;
    try {
      decision = JSON.parse(rawText);
    } catch {
      onLog({
        type: 'status',
        message: `Шаг ${step}: ответ модели обрезался, пробую ещё раз короче...`,
      });
      history.push(
        `Шаг ${step}: Предыдущий ответ оборвался при генерации JSON. Сделай код короче и компактнее.`
      );
      continue;
    }

    if (decision.thought) {
      onLog({ type: 'thought', message: decision.thought });
    }

    if (decision.action === 'write_file' && decision.filePath && typeof decision.content === 'string') {
      const safeRelPath = decision.filePath.replace(/^(\.\.(\/|\\|$))+/, '');
      const fullPath = path.join(workspaceDir, safeRelPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, decision.content, 'utf-8');
      createdFiles.add(safeRelPath);
      buildPassed = false;

      onLog({ type: 'file', message: `Записан файл: ${safeRelPath}`, data: { path: safeRelPath } });
      history.push(`Шаг ${step}: Записан файл ${safeRelPath}.`);
    } else if (decision.action === 'run_build') {
      onLog({ type: 'build', message: 'Запуск npm run build...' });
      try {
        execSync('npm run build', { cwd: workspaceDir, stdio: 'pipe', encoding: 'utf-8' });
        buildPassed = true;
        onLog({ type: 'build_ok', message: 'Сборка прошла успешно!' });
        history.push(`Шаг ${step}: npm run build прошёл успешно.`);
      } catch (err: any) {
        buildPassed = false;
        const errText = ((err.stdout || '') + '\n' + (err.stderr || '')).slice(-2500);
        onLog({ type: 'build_err', message: 'Ошибка сборки, отправляю лог агенту...' });
        history.push(`Шаг ${step}: Ошибка npm run build:\n${errText}`);
      }
    } else if (decision.action === 'finish') {
      if (!buildPassed) {
        history.push(`Шаг ${step}: Нельзя вызвать finish до успешного run_build.`);
        continue;
      }
      onLog({ type: 'done', message: 'Сборка завершена!' });
      break;
    }
  }

  let deployUrl: string | null = null;
  if (buildPassed && process.env.VERCEL_TOKEN) {
    onLog({ type: 'deploy', message: 'Деплою на Vercel...' });
    try {
      const out = execSync(
        `npx vercel --prod --yes --token=${process.env.VERCEL_TOKEN}`,
        { cwd: workspaceDir, encoding: 'utf-8', stdio: 'pipe' }
      );
      const match = out.match(/https:\/\/[^\s]+\.vercel\.app/);
      deployUrl = match ? match[0] : null;
      onLog({ type: 'deployed', message: `Задеплоено: ${deployUrl}`, data: { deployUrl } });
    } catch (e: any) {
      onLog({ type: 'deploy_err', message: `Ошибка деплоя: ${e.message}` });
    }
  }

  return { workspaceDir, deployUrl, files: Array.from(createdFiles) };
}