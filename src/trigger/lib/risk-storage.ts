// risk-storage.ts - File-based Risk Object persistence

// This module provides functions to save, load, and update Risk Objects as JSON files on disk.

import { promises as fs } from 'fs';
import path from 'path';
import { RiskObject } from '../types';
import { recordRiskObjectInWiki } from './risk-memory';

const STORAGE_DIR = path.join(process.cwd(), 'risk_objects');

/**
 * Ensure storage directory exists
 */
async function ensureDir() {
  try {
    await fs.mkdir(STORAGE_DIR, { recursive: true });
  } catch (error) {
    // Directory already exists, ignore
  }
}

/**
 * Save Risk Object to JSON file
 * @param riskObject - Complete Risk Object
 * @returns Path to saved file
 */
export async function saveRiskObject(riskObject: RiskObject): Promise<string> {
  await ensureDir();

  const filename = path.join(STORAGE_DIR, `session_${riskObject.session_id}.json`);
  await fs.writeFile(filename, JSON.stringify(riskObject, null, 2), 'utf-8');
  await recordRiskObjectInWiki(riskObject);

  return filename;
}

/**
 * Load Risk Object from JSON file
 * @param sessionId - Session ID to load
 * @returns Risk Object
 */
export async function loadRiskObject(sessionId: string): Promise<RiskObject> {
  const filename = path.join(STORAGE_DIR, `session_${sessionId}.json`);
  const data = await fs.readFile(filename, 'utf-8');
  return JSON.parse(data) as RiskObject;
}

/**
 * Update existing Risk Object
 * @param sessionId - Session ID to update
 * @param updates - Partial Risk Object with updates
 * @returns Updated Risk Object
 */
export async function updateRiskObject(
  sessionId: string,
  updates: Partial<RiskObject>
): Promise<RiskObject> {
  const existing = await loadRiskObject(sessionId);
  const updated = { ...existing, ...updates };
  await saveRiskObject(updated);
  return updated;
}

/**
 * List all Risk Objects
 * @returns Array of session IDs
 */
export async function listRiskObjects(): Promise<string[]> {
  await ensureDir();

  const files = await fs.readdir(STORAGE_DIR);
  return files
    .filter(f => f.startsWith('session_') && f.endsWith('.json'))
    .map(f => f.replace('session_', '').replace('.json', ''));
}
