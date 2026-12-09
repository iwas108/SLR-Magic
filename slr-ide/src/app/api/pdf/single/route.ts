import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import db, { getConfig, PROJECT_ROOT } from '@/lib/db';
import { getPythonExecutablePath } from '@/lib/services/python-path';
import { validatePdfishBaseUrl } from '@/lib/pdfish/pdfish-grouping';
import { pdfishClient } from '@/lib/services/pdfish-client';
import { getPdfishSettings, importSinglePaperFromPdfish } from '@/lib/services/pdfish-service';
import { NextResponse } from 'next/server';

interface GlobalBatchState {
  isExecuting: boolean;
  steps: string[];
  currentStep: string | null;
  stepStartTime: number | null;
  progress: number;
  statusText: string;
  logs: string[];
  currentItem: string | null;
  indexingState: any | null;
  pipelineStats: {
    matched: number;
    downloaded: number;
    failed: number;
    current: number;
    total: number;
    savedSpaceBytes: number;
    originalSpaceBytes: number;
  };
  activeChild: any | null;
  cancelRequested: boolean;
  listeners: Array<(msg: any) => void>;
}

export async function POST(request: Request) {
  const globalState = (global as any);
  
  if (!globalState.batchState) {
    globalState.batchState = {
      isExecuting: false,
      steps: [],
      currentStep: null,
      stepStartTime: null,
      progress: 0,
      statusText: '',
      logs: [],
      currentItem: null,
      indexingState: null,
      pipelineStats: {
        matched: 0,
        downloaded: 0,
        failed: 0,
        current: 0,
        total: 0,
        savedSpaceBytes: 0,
        originalSpaceBytes: 0
      },
      activeChild: null,
      cancelRequested: false,
      listeners: []
    };
  }

  const batchState = globalState.batchState as GlobalBatchState;

  if (batchState.isExecuting) {
    return NextResponse.json({ error: 'Another pipeline execution is already active.' }, { status: 400 });
  }

  try {
    const { paperId, projectId } = await request.json();
    if (!paperId) {
      return NextResponse.json({ error: 'paperId is required' }, { status: 400 });
    }

    const configProjectId = getConfig('ACTIVE_PROJECT_ID', '');
    const activeProjectId = projectId || configProjectId;

    let paper = db.prepare('SELECT * FROM papers WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))').get(paperId, activeProjectId, activeProjectId) as any;
    if (!paper) {
      paper = db.prepare('SELECT * FROM papers WHERE Paper_ID = ?').get(paperId) as any;
    }

    if (!paper) {
      return NextResponse.json({ error: 'Paper not found in database' }, { status: 404 });
    }

    const resolvedProjectId = String(paper.Project_ID || activeProjectId || configProjectId);

    // Initialize global state for this single-run
    batchState.isExecuting = true;
    batchState.cancelRequested = false;
    batchState.logs = [];
    batchState.progress = 0;
    batchState.currentStep = 'scan';
    batchState.statusText = 'Starting single paper matching...';
    batchState.currentItem = paper.Title;
    batchState.pipelineStats = {
      matched: 0,
      downloaded: 0,
      failed: 0,
      current: 0,
      total: 1,
      savedSpaceBytes: 0,
      originalSpaceBytes: 0
    };

    // Flag the paper as MISSING if ignored/failed
    if (paper.Local_PDF_Status === 'IGNORED' || paper.Local_PDF_Status === 'FAILED' || !paper.Local_PDF_Status) {
      db.prepare("UPDATE papers SET Local_PDF_Status = 'MISSING' WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))").run(paperId, resolvedProjectId, resolvedProjectId);
      db.prepare("UPDATE calibration_papers SET Local_PDF_Status = 'MISSING' WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))").run(paperId, resolvedProjectId, resolvedProjectId);
    }

    const pythonExe = getPythonExecutablePath();
    const cacheMatcherModule = 'python_engine.entrypoints.match_cache';

    const encoder = new TextEncoder();
    
    const stream = new ReadableStream({
      async start(controller) {
        try {
        const pushLog = (msg: string) => {
          batchState.logs.push(msg);
          if (batchState.logs.length > 500) batchState.logs.shift();
          const enriched = {
            event: 'log',
            message: msg,
            pct: batchState.progress,
            progress: batchState.progress,
            pipelineStats: batchState.pipelineStats,
            currentItem: batchState.currentItem
          };
          try {
            controller.enqueue(encoder.encode(JSON.stringify(enriched) + '\n'));
          } catch (e) {}
          
          // Broadcast to global listeners (dashboard widget)
          batchState.listeners.forEach(l => {
            try { l(enriched); } catch (e) {}
          });
        };

        const pushEvent = (evt: any) => {
          let enriched = evt;
          if (evt && typeof evt === 'object') {
            enriched = {
              ...evt,
              pct: batchState.progress,
              progress: batchState.progress,
              pipelineStats: batchState.pipelineStats,
              currentItem: batchState.currentItem,
              message: evt.message || batchState.statusText
            };
          }
          try {
            controller.enqueue(encoder.encode(JSON.stringify(enriched) + '\n'));
          } catch (e) {}
          
          // Broadcast to global listeners
          batchState.listeners.forEach(l => {
            try { l(enriched); } catch (e) {}
          });
        };

        pushEvent({
          event: 'step_start',
          step: 'scan',
          message: 'Starting Cached PDF matching lookup...'
        });

        // 1. Run Cache Matcher
        let matched = false;
        if (!batchState.cancelRequested) {
          await new Promise<void>((resolve) => {
            pushLog(`Spawning cache matcher for ${paperId}...`);
            const child = spawn(pythonExe, ['-u', '-m', cacheMatcherModule, '--project', resolvedProjectId, '--paper', paperId], { cwd: PROJECT_ROOT });
            batchState.activeChild = child;

            let buffer = '';
            child.stdout.on('data', (data) => {
              buffer += data.toString();
              const lines = buffer.split('\n');
              buffer = lines.pop() || '';
              for (const line of lines) {
                if (!line.trim()) continue;
                try {
                  const parsed = JSON.parse(line);
                  if (parsed.event === 'match') {
                    matched = true;
                    batchState.pipelineStats.matched = 1;
                    pushLog(`✓ Cache Match Found: ${parsed.filename} (${parsed.method})`);
                    pushEvent({ ...parsed, step: 'scan' });
                  } else if (parsed.event === 'progress') {
                    pushEvent({ ...parsed, step: 'scan', current: 1, total: 1 });
                  } else if (parsed.event === 'log') {
                    pushLog(parsed.message);
                  } else if (parsed.info) {
                    pushLog(`[INFO]: ${parsed.info}`);
                  }
                } catch {
                  pushLog(line);
                }
              }
            });

            child.stderr.on('data', (data) => {
              pushLog(`[stderr]: ${data.toString()}`);
            });

            child.on('close', (code) => {
              if (buffer.trim()) {
                pushLog(buffer.trim());
              }
              resolve();
            });

            child.on('error', (err) => {
              pushLog(`Cache Matcher Error: ${err.message}`);
              resolve();
            });
          });
        }

        // Verify match status in SQLite
        const dbStatusRow = db.prepare("SELECT Local_PDF_Status, Local_PDF_Path FROM papers WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))").get(paperId, resolvedProjectId, resolvedProjectId) as { Local_PDF_Status: string; Local_PDF_Path: string } | undefined;
        if (dbStatusRow && (
          dbStatusRow.Local_PDF_Status === 'MATCHED' ||
          dbStatusRow.Local_PDF_Status === 'DOWNLOADED' ||
          dbStatusRow.Local_PDF_Status === 'SYNCED' ||
          dbStatusRow.Local_PDF_Status === 'NEEDS_REVIEW'
        )) {
          matched = true;
        }

        pushEvent({
          event: 'step_complete',
          step: 'scan',
          message: matched ? 'Cache match success!' : 'Cache match completed (no match found).'
        });

        // 2. Check PDFish server if not matched locally
        if (!matched && !batchState.cancelRequested) {
          pushEvent({
            event: 'step_start',
            step: 'pdfish',
            message: 'Checking PDFish server for verified PDF...',
          });

          const settings = getPdfishSettings(resolvedProjectId);
          const urlRes = validatePdfishBaseUrl(settings.baseUrl);
          if (!settings.enabled || !urlRes.ok) {
            pushLog(
              'PDFish integration is disabled or not configured. Enable it in Settings -> PDF Retrieval (PDFish).'
            );
          } else {
            const lookup = await pdfishClient.getRecord({
              baseUrl: urlRes.url,
              recordId: paperId,
              batchId: settings.batchId || null,
            });

            if (lookup.status === 'FOUND' && lookup.record?.isValid) {
              const imported = await importSinglePaperFromPdfish({
                projectId: resolvedProjectId,
                paperId,
                batchId: settings.batchId || null,
                baseUrl: urlRes.url,
                expectedSha256: lookup.record.sha256 ?? null,
                retrievalStatus: lookup.record.retrievalStatus ?? null,
              });
              if (imported.status === 'imported' && imported.localStatus && imported.localPath) {
                db.prepare(
                  `UPDATE calibration_papers
                   SET Local_PDF_Status = ?, Local_PDF_Path = ?
                   WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))`
                ).run(imported.localStatus, imported.localPath, paperId, resolvedProjectId, resolvedProjectId);
                batchState.pipelineStats.downloaded = 1;
                pushLog(`✓ Imported verified PDF from PDFish for ${paperId} (${imported.localStatus}).`);
                pushEvent({
                  event: 'paper_success',
                  step: 'pdfish',
                  paper_id: paperId,
                  message: `Imported verified PDF from PDFish (${imported.localStatus}).`,
                });
              } else {
                batchState.pipelineStats.failed = 1;
                pushLog(`✗ PDFish import failed for ${paperId}: ${imported.error || 'Unknown error'}`);
                pushEvent({
                  event: 'paper_fail',
                  step: 'pdfish',
                  paper_id: paperId,
                  error: imported.error || 'Import failed',
                });
              }
            } else if (lookup.status === 'FOUND' && lookup.record && !lookup.record.isValid) {
              pushLog(
                `PDFish status for ${paperId} is '${lookup.record.retrievalStatus ?? 'INVALID'}' (${lookup.record.validityReason || 'not ready'}). Open PDFish to finish retrieval or review.`
              );
            } else if (lookup.status === 'NOT_FOUND') {
              pushLog(
                `${paperId} was not found in PDFish. Push your missing-PDF queue to PDFish in Pipeline Execution -> Data Acquisition, retrieve authorized full texts there, then import.`
              );
            } else {
              pushLog(`Could not reach PDFish (${lookup.reason}). Ensure the PDFish server is running at ${urlRes.url}.`);
            }
          }

          pushEvent({
            event: 'step_complete',
            step: 'pdfish',
            message: 'PDFish lookup completed.',
          });
        }

        // On-disk self-healing check in case file was saved/moved
        const rawFilePath = path.join(PROJECT_ROOT, 'pdf_library', 'raw', `${paperId}.pdf`);
        if (fs.existsSync(rawFilePath)) {
          const currentPaperRow = db.prepare("SELECT Local_PDF_Status, Local_PDF_Path FROM papers WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))").get(paperId, resolvedProjectId, resolvedProjectId) as any;
          if (!currentPaperRow || !currentPaperRow.Local_PDF_Path || currentPaperRow.Local_PDF_Status === 'MISSING' || currentPaperRow.Local_PDF_Status === 'FAILED') {
            db.prepare("UPDATE papers SET Local_PDF_Status = 'MATCHED', Local_PDF_Path = ? WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))").run(`pdf_library/raw/${paperId}.pdf`, paperId, resolvedProjectId, resolvedProjectId);
            db.prepare("UPDATE calibration_papers SET Local_PDF_Status = 'MATCHED', Local_PDF_Path = ? WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))").run(`pdf_library/raw/${paperId}.pdf`, paperId, resolvedProjectId, resolvedProjectId);
          }
        }

        // Final status verify
        const finalPaper = db.prepare("SELECT Local_PDF_Status, Local_PDF_Path FROM papers WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))").get(paperId, resolvedProjectId, resolvedProjectId) as any;
        const success = finalPaper && (
          finalPaper.Local_PDF_Status === 'MATCHED' ||
          finalPaper.Local_PDF_Status === 'DOWNLOADED' ||
          finalPaper.Local_PDF_Status === 'SYNCED' ||
          finalPaper.Local_PDF_Status === 'NEEDS_REVIEW'
        );

        if (batchState.cancelRequested) {
          pushEvent({ event: 'complete', message: 'Acquisition cancelled by user.', isTerminal: true });
        } else if (success) {
          batchState.progress = 100;
          pushEvent({ event: 'complete', message: 'PDF acquired successfully!', isTerminal: true });
        } else {
          pushEvent({ event: 'error', message: 'PDF not yet available locally or in PDFish.', isTerminal: true });
        }
        } finally {
          batchState.isExecuting = false;
          batchState.activeChild = null;
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        }
      },
      cancel() {
        if (batchState.activeChild) {
          try {
            const msg = 'Terminating active subprocess...';
            batchState.logs.push(msg);
            if (batchState.logs.length > 500) batchState.logs.shift();
            batchState.listeners.forEach(l => {
              try { l({ event: 'log', message: msg }); } catch (e) {}
            });
            if (process.platform === 'win32') {
              const execSync = require('child_process').execSync;
              execSync(`taskkill /pid ${batchState.activeChild.pid} /T /F`);
            } else {
              batchState.activeChild.kill('SIGKILL');
            }
          } catch (e) {}
        }
        batchState.isExecuting = false;
        batchState.activeChild = null;
      }
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      }
    });

  } catch (error: any) {
    batchState.isExecuting = false;
    batchState.activeChild = null;
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}
