import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  pullWorkspaceSnapshot,
  pushWorkspaceSnapshot,
  type CloudSyncPayload,
} from './src/db/syncRepository.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';

const baseRecordSchema = {
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  createdBy: z.string(),
  updatedBy: z.string(),
  version: z.number().int().min(1),
  deletedAt: z.string().nullable(),
  deletedBy: z.string().nullable(),
  deviceId: z.string(),
  isDemo: z.boolean(),
};

const syncPayloadSchema = z.object({
  users: z
    .array(
      z.object({
        ...baseRecordSchema,
        fullName: z.string(),
        employeeId: z.string(),
        email: z.string(),
        department: z.string(),
        jobTitle: z.string(),
        role: z.string(),
        status: z.string(),
        passwordHash: z.string(),
        passwordSalt: z.string(),
        iterations: z.number().int(),
      })
    )
    .default([]),
  equipment: z
    .array(
      z.object({
        ...baseRecordSchema,
        code: z.string(),
        tag: z.string(),
        name: z.string(),
        description: z.string(),
        manufacturer: z.string(),
        model: z.string(),
        serialNumber: z.string(),
        productionLine: z.string(),
        sector: z.string(),
        location: z.string(),
        ipAddress: z.string(),
        operatingSystem: z.string(),
        status: z.string(),
      })
    )
    .default([]),
  workOrders: z
    .array(
      z.object({
        ...baseRecordSchema,
        provisionalNumber: z.string(),
        number: z.string().nullable(),
        title: z.string(),
        description: z.string(),
        interventionType: z.string(),
        priority: z.string(),
        requesterId: z.string(),
        responsibleId: z.string(),
        openedAt: z.string(),
        plannedStart: z.string().nullable(),
        plannedEnd: z.string().nullable(),
        actualEnd: z.string().nullable(),
        status: z.string(),
      })
    )
    .default([]),
  activities: z
    .array(
      z.object({
        ...baseRecordSchema,
        workOrderId: z.string(),
        title: z.string(),
        description: z.string(),
        responsibleId: z.string(),
        priority: z.string(),
        status: z.string(),
        plannedStart: z.string().nullable(),
        plannedDeadline: z.string().nullable(),
        actualStart: z.string().nullable(),
        actualEnd: z.string().nullable(),
        progress: z.number().int(),
      })
    )
    .default([]),
  subactivities: z
    .array(
      z.object({
        ...baseRecordSchema,
        activityId: z.string(),
        title: z.string(),
        description: z.string(),
        responsibleId: z.string(),
        status: z.string(),
        plannedDeadline: z.string().nullable(),
        progress: z.number().int(),
      })
    )
    .default([]),
  activityEquipment: z
    .array(
      z.object({
        ...baseRecordSchema,
        activityId: z.string(),
        equipmentId: z.string(),
      })
    )
    .default([]),
  attachments: z
    .array(
      z.object({
        ...baseRecordSchema,
        entityType: z.string(),
        recordId: z.string(),
        category: z.string(),
        caption: z.string(),
        fileName: z.string(),
        mimeType: z.string(),
        width: z.number().int(),
        height: z.number().int(),
        sizeBytes: z.number().int(),
        dataUrl: z.string(),
        thumbnailUrl: z.string(),
        ocrText: z.string().nullable(),
        ocrConfidence: z.number().int().nullable(),
      })
    )
    .default([]),
  auditLogs: z
    .array(
      z.object({
        id: z.string().min(1),
        userId: z.string(),
        timestamp: z.string(),
        entity: z.string(),
        recordId: z.string(),
        operation: z.string(),
        before: z.string().nullable(),
        after: z.string().nullable(),
        justification: z.string().nullable(),
        origin: z.string(),
        operationId: z.string(),
      })
    )
    .default([]),
});

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '35mb' }));

  app.get('/api/cloud/me', requireAuth, (req: AuthRequest, res) => {
    res.json({
      uid: req.user?.uid,
      email: req.user?.email ?? '',
      displayName: typeof req.user?.name === 'string' ? req.user.name : '',
    });
  });

  app.post('/api/sync/push', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Usuário não autenticado.' });
        return;
      }
      const parsed = syncPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Formato de dados inválido para sincronização.',
        });
        return;
      }

      const result = await pushWorkspaceSnapshot(uid, parsed.data as CloudSyncPayload);
      res.json({ ok: true, ...result });
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'Erro ao sincronizar dados para a nuvem.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/sync/pull', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Usuário não autenticado.' });
        return;
      }
      const result = await pullWorkspaceSnapshot(uid);
      res.json({ ok: true, ...result });
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'Erro ao recuperar dados sincronizados da nuvem.';
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // HMR está desabilitado neste ambiente; fornece os exports de estilo e contexto HMR
    // sem abrir WebSocket na porta 24678 (evita "WebSocket closed without opened").
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`IMS server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
