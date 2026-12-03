import { Injectable } from '@angular/core';
import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  Pillar,
  FunctionCapability,
  MaturityStage,
  TechnologyProcess,
  AssessmentResponse,
  AssessmentStatus,
  // V2 Models
  ProcessTechnologyGroup,
  MaturityStageImplementation,
  Assessment,
  StageImplementationDetail
} from '../models/ztmm.models';
import { LoggingService } from './logging.service';

// IndexedDB schema for the ZTMM Assessment application
interface ZtmmDB extends DBSchema {
  // V1 Stores (Legacy - kept for backward compatibility)
  pillars: {
    key: number;
    value: Pillar & { order_index?: number };
    indexes: { 'by-order': number; 'by-name': string };
  };
  functionCapabilities: {
    key: number;
    value: FunctionCapability & { order_index?: number };
    indexes: { 'by-pillar': number; 'by-order': number };
  };
  maturityStages: {
    key: number;
    value: MaturityStage;
    indexes: { 'by-name': string };
  };
  technologiesProcesses: {
    key: number;
    value: TechnologyProcess;
    indexes: { 'by-function-capability': number; 'by-maturity-stage': number };
  };
  assessmentResponses: {
    key: number;
    value: AssessmentResponse;
    indexes: { 'by-tech-process': number };
  };
  backups: {
    key: string;
    value: {
      name: string;
      data: unknown;
      timestamp: number;
    };
  };

  // V2 Stores (New Maturity Model)
  processTechnologyGroups: {
    key: number;
    value: ProcessTechnologyGroup;
    indexes: {
      'by-function-capability': number;
      'by-order': number;
      'by-type': string;
    };
  };
  maturityStageImplementations: {
    key: number;
    value: MaturityStageImplementation;
    indexes: {
      'by-group': number;
      'by-stage': number;
      'by-group-stage': [number, number]; // Compound index
    };
  };
  assessments: {
    key: number;
    value: Assessment;
    indexes: {
      'by-group': number;
      'by-achieved-stage': number;
      'by-target-stage': number;
      'by-status': string;
    };
  };
  stageImplementationDetails: {
    key: number;
    value: StageImplementationDetail;
    indexes: {
      'by-assessment': number;
      'by-stage': number;
      'by-status': string;
    };
  };

  // Version 3: simple key/value application settings (e.g. report summary)
  settings: {
    key: string;
    value: { key: string; value: string };
  };
}

@Injectable({ providedIn: 'root' })
export class IndexedDBService {
  private db: IDBPDatabase<ZtmmDB> | null = null;
  private isInitialized = false;
  private dbName = 'ztmm-assessment'; // Default database name
  private readonly LOG_CONTEXT = 'IndexedDBService';

  constructor(private logger: LoggingService) {}

  /**
   * Set a custom database name (primarily for testing)
   * Must be called before initialize()
   */
  setDatabaseName(name: string): void {
    if (this.isInitialized) {
      throw new Error('Cannot change database name after initialization');
    }
    this.dbName = name;
  }

  // Default data to be inserted on first initialization
  private readonly defaultPillars: (Pillar & { order_index: number })[] = [
    { id: 1, name: 'Identity', order_index: 1 },
    { id: 2, name: 'Devices', order_index: 2 },
    { id: 3, name: 'Networks', order_index: 3 },
    { id: 4, name: 'Applications & Workloads', order_index: 4 },
    { id: 5, name: 'Data', order_index: 5 }
  ];

  private readonly defaultMaturityStages: MaturityStage[] = [
    { id: 1, name: 'Traditional' },
    { id: 2, name: 'Initial' },
    { id: 3, name: 'Advanced' },
    { id: 4, name: 'Optimal' }
  ];

  private readonly defaultFunctionCapabilities: (FunctionCapability & { order_index: number })[] = [
    // Identity pillar functions and capabilities
    { id: 1, name: 'Authentication', type: 'Function', pillar_id: 1, order_index: 1 },
    { id: 2, name: 'Identity Stores', type: 'Function', pillar_id: 1, order_index: 2 },
    { id: 3, name: 'Risk Assessments', type: 'Function', pillar_id: 1, order_index: 3 },
    { id: 4, name: 'Access Management', type: 'Function', pillar_id: 1, order_index: 4 },
    { id: 5, name: 'Visibility & Analytics', type: 'Capability', pillar_id: 1, order_index: 5 },
    { id: 6, name: 'Automation & Orchestration', type: 'Capability', pillar_id: 1, order_index: 6 },
    { id: 7, name: 'Governance', type: 'Capability', pillar_id: 1, order_index: 7 },

    // Devices pillar functions and capabilities
    { id: 8, name: 'Policy Enforcement & Compliance Monitoring', type: 'Function', pillar_id: 2, order_index: 8 },
    { id: 9, name: 'Asset & Supply Chain Risk Management', type: 'Function', pillar_id: 2, order_index: 9 },
    { id: 10, name: 'Resource Access', type: 'Function', pillar_id: 2, order_index: 10 },
    { id: 11, name: 'Device Threat Protection', type: 'Function', pillar_id: 2, order_index: 11 },
    { id: 12, name: 'Visibility & Analytics', type: 'Capability', pillar_id: 2, order_index: 12 },
    { id: 13, name: 'Automation & Orchestration', type: 'Capability', pillar_id: 2, order_index: 13 },
    { id: 14, name: 'Governance', type: 'Capability', pillar_id: 2, order_index: 14 },

    // Networks pillar functions and capabilities
    { id: 15, name: 'Network Segmentation', type: 'Function', pillar_id: 3, order_index: 15 },
    { id: 16, name: 'Network Traffic Management', type: 'Function', pillar_id: 3, order_index: 16 },
    { id: 17, name: 'Traffic Encryption', type: 'Function', pillar_id: 3, order_index: 17 },
    { id: 18, name: 'Network Resilience', type: 'Function', pillar_id: 3, order_index: 18 },
    { id: 19, name: 'Visibility & Analytics', type: 'Capability', pillar_id: 3, order_index: 19 },
    { id: 20, name: 'Automation & Orchestration', type: 'Capability', pillar_id: 3, order_index: 20 },
    { id: 21, name: 'Governance', type: 'Capability', pillar_id: 3, order_index: 21 },

    // Applications & Workloads pillar functions and capabilities
    { id: 22, name: 'Application Access', type: 'Function', pillar_id: 4, order_index: 22 },
    { id: 23, name: 'Application Threat Protections', type: 'Function', pillar_id: 4, order_index: 23 },
    { id: 24, name: 'Accessible Applications', type: 'Function', pillar_id: 4, order_index: 24 },
    { id: 25, name: 'Secure Application Development & Deployment Workflow', type: 'Function', pillar_id: 4, order_index: 25 },
    { id: 26, name: 'Application Security Testing', type: 'Function', pillar_id: 4, order_index: 26 },
    { id: 27, name: 'Visibility & Analytics', type: 'Capability', pillar_id: 4, order_index: 27 },
    { id: 28, name: 'Automation & Orchestration', type: 'Capability', pillar_id: 4, order_index: 28 },
    { id: 29, name: 'Governance', type: 'Capability', pillar_id: 4, order_index: 29 },

    // Data pillar functions and capabilities
    { id: 30, name: 'Data Inventory', type: 'Function', pillar_id: 5, order_index: 30 },
    { id: 31, name: 'Data Categorization', type: 'Function', pillar_id: 5, order_index: 31 },
    { id: 32, name: 'Data Availability', type: 'Function', pillar_id: 5, order_index: 32 },
    { id: 33, name: 'Data Access', type: 'Function', pillar_id: 5, order_index: 33 },
    { id: 34, name: 'Data Encryption', type: 'Function', pillar_id: 5, order_index: 34 },
    { id: 35, name: 'Visibility & Analytics', type: 'Capability', pillar_id: 5, order_index: 35 },
    { id: 36, name: 'Automation & Orchestration', type: 'Capability', pillar_id: 5, order_index: 36 },
    { id: 37, name: 'Governance', type: 'Capability', pillar_id: 5, order_index: 37 }
  ];

  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      // Open IndexedDB with proper schema setup
      // Version 2: Added V2 maturity model stores
      // Version 3: Added settings store (report summary)
      const logger = this.logger; // Capture logger for use in upgrade callback
      this.db = await openDB<ZtmmDB>(this.dbName, 3, {
        upgrade(db, oldVersion, newVersion) {
          logger.info(`Upgrading database from version ${oldVersion} to ${newVersion}`, 'IndexedDBService');

          // Version 1: Original schema (V1 stores)
          if (oldVersion < 1) {
            // Create V1 object stores with indexes

            // Pillars store
            if (!db.objectStoreNames.contains('pillars')) {
              const pillarStore = db.createObjectStore('pillars', { keyPath: 'id', autoIncrement: true });
              pillarStore.createIndex('by-order', 'order_index');
              pillarStore.createIndex('by-name', 'name', { unique: true });
            }

            // Function capabilities store
            if (!db.objectStoreNames.contains('functionCapabilities')) {
              const fcStore = db.createObjectStore('functionCapabilities', { keyPath: 'id', autoIncrement: true });
              fcStore.createIndex('by-pillar', 'pillar_id');
              fcStore.createIndex('by-order', 'order_index');
            }

            // Maturity stages store
            if (!db.objectStoreNames.contains('maturityStages')) {
              const msStore = db.createObjectStore('maturityStages', { keyPath: 'id', autoIncrement: true });
              msStore.createIndex('by-name', 'name', { unique: true });
            }

            // Technologies/processes store (V1)
            if (!db.objectStoreNames.contains('technologiesProcesses')) {
              const tpStore = db.createObjectStore('technologiesProcesses', { keyPath: 'id', autoIncrement: true });
              tpStore.createIndex('by-function-capability', 'function_capability_id');
              tpStore.createIndex('by-maturity-stage', 'maturity_stage_id');
            }

            // Assessment responses store (V1)
            if (!db.objectStoreNames.contains('assessmentResponses')) {
              const arStore = db.createObjectStore('assessmentResponses', { keyPath: 'id', autoIncrement: true });
              arStore.createIndex('by-tech-process', 'tech_process_id', { unique: true });
            }

            // Backups store
            if (!db.objectStoreNames.contains('backups')) {
              db.createObjectStore('backups', { keyPath: 'name' });
            }
          }

          // Version 2: Add V2 maturity model stores
          if (oldVersion < 2) {
            logger.info('Creating V2 maturity model stores...', 'IndexedDBService');

            // ProcessTechnologyGroups store
            if (!db.objectStoreNames.contains('processTechnologyGroups')) {
              const ptgStore = db.createObjectStore('processTechnologyGroups', { keyPath: 'id', autoIncrement: true });
              ptgStore.createIndex('by-function-capability', 'function_capability_id');
              ptgStore.createIndex('by-order', 'order_index');
              ptgStore.createIndex('by-type', 'type');
            }

            // MaturityStageImplementations store
            if (!db.objectStoreNames.contains('maturityStageImplementations')) {
              const msiStore = db.createObjectStore('maturityStageImplementations', { keyPath: 'id', autoIncrement: true });
              msiStore.createIndex('by-group', 'process_technology_group_id');
              msiStore.createIndex('by-stage', 'maturity_stage_id');
              // Compound index for efficient lookups by both group and stage
              msiStore.createIndex('by-group-stage', ['process_technology_group_id', 'maturity_stage_id'], { unique: true });
            }

            // Assessments store (V2)
            if (!db.objectStoreNames.contains('assessments')) {
              const assessStore = db.createObjectStore('assessments', { keyPath: 'id', autoIncrement: true });
              assessStore.createIndex('by-group', 'process_technology_group_id', { unique: true });
              assessStore.createIndex('by-achieved-stage', 'achieved_maturity_stage_id');
              assessStore.createIndex('by-target-stage', 'target_maturity_stage_id');
              assessStore.createIndex('by-status', 'implementation_status');
            }

            // StageImplementationDetails store
            if (!db.objectStoreNames.contains('stageImplementationDetails')) {
              const sidStore = db.createObjectStore('stageImplementationDetails', { keyPath: 'id', autoIncrement: true });
              sidStore.createIndex('by-assessment', 'assessment_id');
              sidStore.createIndex('by-stage', 'maturity_stage_id');
              sidStore.createIndex('by-status', 'status');
            }
          }

          // Version 3: Add settings store
          if (oldVersion < 3) {
            if (!db.objectStoreNames.contains('settings')) {
              db.createObjectStore('settings', { keyPath: 'key' });
            }
          }
        }
      });

      // Initialize with default data if empty
      await this.initializeDefaultData();

      this.isInitialized = true;
      this.logger.info('IndexedDB service initialized successfully', this.LOG_CONTEXT);
    } catch (error) {
      this.logger.error('Failed to initialize IndexedDB service', error as Error, this.LOG_CONTEXT);
      throw new Error('Database initialization failed');
    }
  }

  private async initializeDefaultData(): Promise<void> {
    if (!this.db) return;

    try {
      // Check if we already have data
      const existingPillars = await this.db.getAll('pillars');

      if (existingPillars.length === 0) {
        this.logger.info('Initializing with default ZTMM framework data...', this.LOG_CONTEXT);

        // Insert default maturity stages
        const tx1 = this.db.transaction('maturityStages', 'readwrite');
        for (const stage of this.defaultMaturityStages) {
          await tx1.store.put(stage);
        }

        // Insert default pillars
        const tx2 = this.db.transaction('pillars', 'readwrite');
        for (const pillar of this.defaultPillars) {
          await tx2.store.put(pillar);
        }

        // Insert default function capabilities
        const tx3 = this.db.transaction('functionCapabilities', 'readwrite');
        for (const fc of this.defaultFunctionCapabilities) {
          await tx3.store.put(fc);
        }

        this.logger.info('Default ZTMM framework data initialized', this.LOG_CONTEXT);
      }
    } catch (error) {
      this.logger.error('Error initializing default data', error as Error, this.LOG_CONTEXT);
      throw error;
    }
  }

  // Pillar operations
  async getPillars(): Promise<Pillar[]> {
    await this.ensureInitialized();
    try {
      const pillars = await this.getDatabase().getAllFromIndex('pillars', 'by-order');
      this.logger.debug('Retrieved pillars from IndexedDB', this.LOG_CONTEXT, { count: pillars.length });
      return (pillars || []).map(p => ({ id: p.id, name: p.name }));
    } catch (error) {
      this.logger.error('Error getting pillars', error as Error, this.LOG_CONTEXT);
      return [];
    }
  }

  async addPillar(name: string): Promise<void> {
    await this.ensureInitialized();

    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      throw new Error('Pillar name is required');
    }
    if (name.length > 255) {
      throw new Error('Pillar name cannot exceed 255 characters');
    }

    // Check for duplicates
    try {
      const existing = await this.getDatabase().getFromIndex('pillars', 'by-name', name.trim());
      if (existing) {
        throw new Error('Pillar with this name already exists');
      }
      // No duplicate found, proceed with creation
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes('already exists')) {
        throw error;
      }
      // Other errors (like database access issues) - log and continue
      this.logger.warn('Error checking for duplicate pillar', this.LOG_CONTEXT, { error });
    }

    const newPillar: Omit<Pillar, 'id'> & { order_index: number } = {
      name: name.trim(),
      order_index: (await this.getDatabase().count('pillars')) + 1
    };

    const id = await this.getDatabase().add('pillars', newPillar as Pillar & { order_index: number });
    this.logger.info('Pillar added', this.LOG_CONTEXT, { id, name: name.trim() });
  }

  async removePillar(id: number): Promise<void> {
    await this.ensureInitialized();

    if (!Number.isInteger(id) || id < 1) {
      throw new Error('Invalid pillar ID');
    }

    const tx = this.getDatabase().transaction(['pillars', 'functionCapabilities', 'technologiesProcesses', 'assessmentResponses'], 'readwrite');

    try {
      // Get all function capabilities for this pillar
      const functionCapabilities = await tx.objectStore('functionCapabilities').index('by-pillar').getAll(id);

      // Remove assessment responses for technologies/processes under this pillar
      for (const fc of functionCapabilities) {
        const techProcesses = await tx.objectStore('technologiesProcesses').index('by-function-capability').getAll(fc.id);
        for (const tp of techProcesses) {
          const assessmentResponse = await tx.objectStore('assessmentResponses').index('by-tech-process').get(tp.id);
          if (assessmentResponse) {
            await tx.objectStore('assessmentResponses').delete(assessmentResponse.id);
          }
        }

        // Remove technologies/processes under this function capability
        for (const tp of techProcesses) {
          await tx.objectStore('technologiesProcesses').delete(tp.id);
        }
      }

      // Remove all function capabilities under this pillar
      for (const fc of functionCapabilities) {
        await tx.objectStore('functionCapabilities').delete(fc.id);
      }

      // Remove the pillar
      await tx.objectStore('pillars').delete(id);

      await tx.done;
      this.logger.info('Pillar removed', this.LOG_CONTEXT, { id });
    } catch (error) {
      this.logger.error('Error removing pillar', error as Error, this.LOG_CONTEXT, { id });
      throw error;
    }
  }

  async editPillar(id: number, name: string): Promise<void> {
    await this.ensureInitialized();

    if (!Number.isInteger(id) || id < 1) {
      throw new Error('Invalid pillar ID');
    }
    if (!name || name.trim().length === 0) {
      throw new Error('Pillar name is required');
    }

    const pillar = await this.getDatabase().get('pillars', id);
    if (!pillar) {
      throw new Error('Pillar not found');
    }

    const oldName = pillar.name;
    pillar.name = name.trim();
    await this.getDatabase().put('pillars', pillar);
    this.logger.info('Pillar updated', this.LOG_CONTEXT, { id, oldName, newName: name.trim() });
  }

  async savePillarOrder(order: number[]): Promise<void> {
    await this.ensureInitialized();

    if (!Array.isArray(order) || order.length === 0) {
      throw new Error('Invalid order array');
    }

    const tx = this.getDatabase().transaction('pillars', 'readwrite');

    for (let i = 0; i < order.length; i++) {
      const pillar = await tx.store.get(order[i]);
      if (pillar) {
        pillar.order_index = i;
        await tx.store.put(pillar);
      }
    }

    await tx.done;
  }

  // Function Capability operations
  async getFunctionCapabilities(): Promise<FunctionCapability[]> {
    await this.ensureInitialized();
    try {
      const capabilities = await this.getDatabase().getAllFromIndex('functionCapabilities', 'by-order');
      this.logger.debug('Retrieved function capabilities from IndexedDB', this.LOG_CONTEXT, { count: capabilities.length });
      return (capabilities || []).map(fc => ({
        id: fc.id,
        name: fc.name,
        type: fc.type,
        pillar_id: fc.pillar_id
      }));
    } catch (error) {
      this.logger.error('Error getting function capabilities', error as Error, this.LOG_CONTEXT);
      return [];
    }
  }

  // Public methods to get all raw records for export
  public async getAllRawPillars(): Promise<any[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAll('pillars');
  }

  public async getAllRawFunctionCapabilities(): Promise<any[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAll('functionCapabilities');
  }

  async addFunctionCapability(name: string, type: 'Function' | 'Capability', pillarId: number): Promise<void> {
    await this.ensureInitialized();

    if (!name || name.trim().length === 0) {
      throw new Error('Function/Capability name is required');
    }
    if (!['Function', 'Capability'].includes(type)) {
      throw new Error('Type must be either Function or Capability');
    }
    if (!Number.isInteger(pillarId) || pillarId < 1) {
      throw new Error('Invalid pillar ID');
    }

    const newFunctionCapability: Omit<FunctionCapability, 'id'> & { order_index: number } = {
      name: name.trim(),
      type,
      pillar_id: pillarId,
      order_index: (await this.getDatabase().count('functionCapabilities')) + 1
    };

    const id = await this.getDatabase().add('functionCapabilities', newFunctionCapability as FunctionCapability & { order_index: number });
    this.logger.info('Function/Capability added', this.LOG_CONTEXT, { id, name: name.trim(), type, pillarId });
  }

  async removeFunctionCapability(id: number): Promise<void> {
    await this.ensureInitialized();

    if (!Number.isInteger(id) || id < 1) {
      throw new Error('Invalid function capability ID');
    }

    const tx = this.getDatabase().transaction(['functionCapabilities', 'technologiesProcesses', 'assessmentResponses'], 'readwrite');

    try {
      // Get all technologies/processes for this function capability
      const techProcesses = await tx.objectStore('technologiesProcesses').index('by-function-capability').getAll(id);

      // Remove assessment responses for these technologies/processes
      for (const tp of techProcesses) {
        const assessmentResponse = await tx.objectStore('assessmentResponses').index('by-tech-process').get(tp.id);
        if (assessmentResponse) {
          await tx.objectStore('assessmentResponses').delete(assessmentResponse.id);
        }
      }

      // Remove technologies/processes under this function capability
      for (const tp of techProcesses) {
        await tx.objectStore('technologiesProcesses').delete(tp.id);
      }

      // Remove the function capability
      await tx.objectStore('functionCapabilities').delete(id);

      await tx.done;
      this.logger.info('Function/Capability removed', this.LOG_CONTEXT, { id });
    } catch (error) {
      this.logger.error('Error removing function capability', error as Error, this.LOG_CONTEXT, { id });
      throw error;
    }
  }

  async editFunctionCapability(id: number, name: string, type: 'Function' | 'Capability', pillarId: number): Promise<void> {
    await this.ensureInitialized();

    if (!Number.isInteger(id) || id < 1) {
      throw new Error('Invalid function capability ID');
    }
    if (!name || name.trim().length === 0) {
      throw new Error('Function/Capability name is required');
    }
    if (!['Function', 'Capability'].includes(type)) {
      throw new Error('Type must be either Function or Capability');
    }
    if (!Number.isInteger(pillarId) || pillarId < 1) {
      throw new Error('Invalid pillar ID');
    }

    const functionCapability = await this.getDatabase().get('functionCapabilities', id);
    if (!functionCapability) {
      throw new Error('Function capability not found');
    }

    functionCapability.name = name.trim();
    functionCapability.type = type;
    functionCapability.pillar_id = pillarId;

    await this.getDatabase().put('functionCapabilities', functionCapability);
    this.logger.info('Function/Capability updated', this.LOG_CONTEXT, { id, name: name.trim(), type, pillarId });
  }

  async saveFunctionOrder(order: number[]): Promise<void> {
    await this.ensureInitialized();

    if (!Array.isArray(order) || order.length === 0) {
      throw new Error('Invalid order array');
    }

    const tx = this.getDatabase().transaction('functionCapabilities', 'readwrite');

    for (let i = 0; i < order.length; i++) {
      const fc = await tx.store.get(order[i]);
      if (fc) {
        fc.order_index = i;
        await tx.store.put(fc);
      }
    }

    await tx.done;
  }

  // Maturity Stage operations
  async getMaturityStages(): Promise<MaturityStage[]> {
    await this.ensureInitialized();
    try {
      const result = await this.getDatabase().getAll('maturityStages');
      return result || [];
    } catch (error) {
      this.logger.error('Error getting maturity stages', error as Error, this.LOG_CONTEXT);
      return [];
    }
  }

  // Technology Process operations (V1 - Legacy)
  /**
   * @deprecated V1 method - kept for import/migration only.
   * For new code, use TechnologyService.getTechnologies() or ProcessService.getProcesses().
   */
  async getTechnologiesProcesses(functionCapabilityId?: number): Promise<TechnologyProcess[]> {
    await this.ensureInitialized();

    if (functionCapabilityId !== undefined) {
      return await this.getDatabase().getAllFromIndex('technologiesProcesses', 'by-function-capability', functionCapabilityId);
    } else {
      return await this.getDatabase().getAll('technologiesProcesses');
    }
  }

  /**
   * @deprecated V1 method - kept for import/migration only.
   * For new code, use TechnologyService.getTechnologies() or ProcessService.getProcesses().
   */
  async getAllTechnologiesProcesses(): Promise<TechnologyProcess[]> {
    await this.ensureInitialized();
    try {
      const result = await this.getDatabase().getAll('technologiesProcesses');
      return result || [];
    } catch (error) {
      this.logger.error('Error getting all technologies/processes', error as Error, this.LOG_CONTEXT);
      return [];
    }
  }

  /**
   * @deprecated V1 method - kept for import/migration only.
   * For new code, use TechnologyService.getTechnologies() or ProcessService.getProcesses().
   */
  async getTechnologiesProcessesByFunction(functionCapabilityId: number): Promise<TechnologyProcess[]> {
    await this.ensureInitialized();

    if (!Number.isInteger(functionCapabilityId) || functionCapabilityId < 1) {
      throw new Error('Invalid function capability ID');
    }

    try {
      const result = await this.getDatabase().getAllFromIndex('technologiesProcesses', 'by-function-capability', functionCapabilityId);
      return result || [];
    } catch (error) {
      this.logger.error('Error getting technologies/processes by function', error as Error, this.LOG_CONTEXT, { functionCapabilityId });
      return [];
    }
  }

  /**
   * @deprecated V1 method - kept for import/migration only.
   * For new code, use TechnologyService.addTechnology() or ProcessService.addProcess().
   */
  async addTechnologyProcess(name: string, description: string, type: 'Technology' | 'Process', functionCapabilityId: number, maturityStageId: number): Promise<void> {
    await this.ensureInitialized();

    if (!name || name.trim().length === 0) {
      throw new Error('Technology/Process name is required');
    }
    if (name.length > 100) {
      throw new Error('Name cannot exceed 100 characters');
    }
    if (!description || description.trim().length === 0) {
      throw new Error('Technology/Process description is required');
    }
    if (description.length > 500) {
      throw new Error('Description cannot exceed 500 characters');
    }
    if (!['Technology', 'Process'].includes(type)) {
      throw new Error('Type must be either Technology or Process');
    }
    if (!Number.isInteger(functionCapabilityId) || functionCapabilityId < 1) {
      throw new Error('Invalid function capability ID');
    }
    if (!Number.isInteger(maturityStageId) || maturityStageId < 1) {
      throw new Error('Invalid maturity stage ID');
    }

    const newTechnologyProcess: Omit<TechnologyProcess, 'id'> = {
      name: name.trim(),
      description: description.trim(),
      type,
      function_capability_id: functionCapabilityId,
      maturity_stage_id: maturityStageId
    };

    await this.getDatabase().add('technologiesProcesses', newTechnologyProcess as TechnologyProcess);
  }

  /**
   * @deprecated V1 method - kept for import/migration only.
   * For new code, use TechnologyService.deleteTechnology() or ProcessService.deleteProcess().
   */
  async removeTechnologyProcess(id: number): Promise<void> {
    await this.ensureInitialized();

    if (!Number.isInteger(id) || id < 1) {
      throw new Error('Invalid technology process ID');
    }

    const tx = this.getDatabase().transaction(['technologiesProcesses', 'assessmentResponses'], 'readwrite');

    try {
      // Remove assessment response for this technology process
      const assessmentResponse = await tx.objectStore('assessmentResponses').index('by-tech-process').get(id);
      if (assessmentResponse) {
        await tx.objectStore('assessmentResponses').delete(assessmentResponse.id);
      }

      // Remove the technology process
      await tx.objectStore('technologiesProcesses').delete(id);

      await tx.done;
    } catch (error) {
      this.logger.error('Error removing technology process', error as Error, this.LOG_CONTEXT, { id });
      throw error;
    }
  }

  /**
   * @deprecated V1 method - kept for import/migration only.
   * For new code, use TechnologyService.updateTechnology() or ProcessService.updateProcess().
   */
  async editTechnologyProcess(id: number, name: string, description: string, type: 'Technology' | 'Process', functionCapabilityId: number, maturityStageId: number): Promise<void> {
    await this.ensureInitialized();

    if (!Number.isInteger(id) || id < 1) {
      throw new Error('Invalid technology process ID');
    }
    if (!name || name.trim().length === 0) {
      throw new Error('Technology/Process name is required');
    }
    if (name.length > 100) {
      throw new Error('Name cannot exceed 100 characters');
    }
    if (!description || description.trim().length === 0) {
      throw new Error('Technology/Process description is required');
    }
    if (description.length > 500) {
      throw new Error('Description cannot exceed 500 characters');
    }
    if (!['Technology', 'Process'].includes(type)) {
      throw new Error('Type must be either Technology or Process');
    }
    if (!Number.isInteger(functionCapabilityId) || functionCapabilityId < 1) {
      throw new Error('Invalid function capability ID');
    }
    if (!Number.isInteger(maturityStageId) || maturityStageId < 1) {
      throw new Error('Invalid maturity stage ID');
    }

    const techProcess = await this.getDatabase().get('technologiesProcesses', id);
    if (!techProcess) {
      throw new Error('Technology process not found');
    }

    techProcess.name = name.trim();
    techProcess.description = description.trim();
    techProcess.type = type;
    techProcess.function_capability_id = functionCapabilityId;
    techProcess.maturity_stage_id = maturityStageId;

    await this.getDatabase().put('technologiesProcesses', techProcess);
  }

  // Assessment operations (V1 - Legacy)
  /**
   * @deprecated V1 method - kept for import/migration only.
   * For new code, use saveAssessmentV2() for V2 assessment data.
   */
  async saveAssessment(techProcessId: number, status: AssessmentStatus, notes?: string): Promise<void> {
    await this.ensureInitialized();

    if (!Number.isInteger(techProcessId) || techProcessId < 1) {
      throw new Error('Invalid technology process ID');
    }
    const validStatuses: AssessmentStatus[] = ['Not Implemented', 'Partially Implemented', 'Fully Implemented', 'Superseded'];
    if (!validStatuses.includes(status)) {
      throw new Error('Invalid assessment status');
    }
    if (notes && notes.length > 2000) {
      throw new Error('Notes cannot exceed 2000 characters');
    }

    const tx = this.getDatabase().transaction('assessmentResponses', 'readwrite');

    try {
      // Check if assessment already exists
      const existingAssessment = await tx.store.index('by-tech-process').get(techProcessId);

      if (existingAssessment) {
        // Update existing assessment
        existingAssessment.status = status;
        existingAssessment.notes = notes || undefined;
        await tx.store.put(existingAssessment);
      } else {
        // Create new assessment
        const newAssessment = {
          tech_process_id: techProcessId,
          status,
          notes: notes || undefined
        };
        await tx.store.add(newAssessment as AssessmentResponse);
      }

      await tx.done;
    } catch (error) {
      this.logger.error('Error saving assessment', error as Error, this.LOG_CONTEXT, { techProcessId, status });
      throw error;
    }
  }

  /**
   * @deprecated V1 method - kept for import/migration only.
   * For new code, use getAssessmentsV2() for V2 assessment data.
   */
  async getAssessmentResponses(): Promise<AssessmentResponse[]> {
    await this.ensureInitialized();
    try {
      const result = await this.getDatabase().getAll('assessmentResponses');
      return result || [];
    } catch (error) {
      this.logger.error('Error getting assessment responses', error as Error, this.LOG_CONTEXT);
      return [];
    }
  }

  // Utility operations
  async exportDatabase(): Promise<Uint8Array> {
    await this.ensureInitialized();

    try {
      // Export all data as JSON
      const data = {
        pillars: await this.getDatabase().getAll('pillars'),
        functionCapabilities: await this.getDatabase().getAll('functionCapabilities'),
        maturityStages: await this.getDatabase().getAll('maturityStages'),
        technologiesProcesses: await this.getDatabase().getAll('technologiesProcesses'),
        assessmentResponses: await this.getDatabase().getAll('assessmentResponses')
      };

      // Convert to string and then to Uint8Array
      const jsonString = JSON.stringify(data);
      const encoder = new TextEncoder();
      return encoder.encode(jsonString);
    } catch (error) {
      this.logger.error('Database export failed', error as Error, this.LOG_CONTEXT);
      throw new Error('Failed to export database');
    }
  }

  async importDatabase(data: Uint8Array): Promise<void> {
    await this.ensureInitialized();

    try {
      // Create backup before importing
      await this.createBackup();

      // Convert Uint8Array to string and parse JSON
      const decoder = new TextDecoder();
      const jsonString = decoder.decode(data);
      const importData = JSON.parse(jsonString);

      // Clear existing data and import new data
      await this.clearAllData();
      await this.importDataWithPreservedIds(importData);

      this.logger.info('Database imported successfully', this.LOG_CONTEXT);
    } catch (error) {
      this.logger.error('Database import failed', error as Error, this.LOG_CONTEXT);
      throw new Error('Failed to import database');
    }
  }

  async createBackup(): Promise<void> {
    await this.ensureInitialized();

    try {
      const data = await this.exportDatabase();
      const timestamp = Date.now();

      const backup = {
        name: `backup_${timestamp}`,
        data,
        timestamp
      };

      await this.getDatabase().put('backups', backup);
      this.logger.info('Database backup created', this.LOG_CONTEXT, { timestamp });
    } catch (error) {
      this.logger.error('Failed to create backup', error as Error, this.LOG_CONTEXT);
      throw new Error('Backup creation failed');
    }
  }

  async getBackups(): Promise<{ name: string; timestamp: number }[]> {
    await this.ensureInitialized();

    const backups = await this.getDatabase().getAll('backups');
    return backups.map(backup => ({
      name: backup.name,
      timestamp: backup.timestamp
    })).sort((a, b) => b.timestamp - a.timestamp);
  }

  async restoreBackup(backupName: string): Promise<void> {
    await this.ensureInitialized();

    const backup = await this.getDatabase().get('backups', backupName);
    if (!backup) {
      throw new Error('Backup not found');
    }

    if (!(backup.data instanceof Uint8Array)) {
      throw new Error('Invalid backup data format');
    }

    await this.importDatabase(backup.data);
  }

  async clearAllData(): Promise<void> {
    await this.ensureInitialized();

    try {
      const tx = this.getDatabase().transaction(['assessmentResponses', 'technologiesProcesses', 'functionCapabilities', 'pillars'], 'readwrite');

      // Clear all data in proper order due to foreign key relationships
      await tx.objectStore('assessmentResponses').clear();
      await tx.objectStore('technologiesProcesses').clear();

      // Clear only non-default function capabilities
      const allFunctionCapabilities = await tx.objectStore('functionCapabilities').getAll();
      for (const fc of allFunctionCapabilities) {
        if (fc.id > 37) { // Only remove user-added function capabilities
          await tx.objectStore('functionCapabilities').delete(fc.id);
        }
      }

      // Clear only non-default pillars
      const allPillars = await tx.objectStore('pillars').getAll();
      for (const pillar of allPillars) {
        if (!this.defaultPillars.some(dp => dp.name === pillar.name)) {
          await tx.objectStore('pillars').delete(pillar.id);
        }
      }

      await tx.done;
      this.logger.info('All user data cleared successfully (default pillars and capabilities preserved)', this.LOG_CONTEXT);
    } catch (error) {
      this.logger.error('Error clearing database', error as Error, this.LOG_CONTEXT);
      throw error;
    }
  }

  async resetDatabase(skipDefaultInit = false): Promise<void> {
    await this.ensureInitialized();

    try {
      this.logger.info('Starting complete database reset...', this.LOG_CONTEXT);

      // Clear all object stores
      const tx = this.getDatabase().transaction(['assessmentResponses', 'technologiesProcesses', 'functionCapabilities', 'pillars', 'maturityStages'], 'readwrite');

      await tx.objectStore('assessmentResponses').clear();
      await tx.objectStore('technologiesProcesses').clear();
      await tx.objectStore('functionCapabilities').clear();
      await tx.objectStore('pillars').clear();
      await tx.objectStore('maturityStages').clear();

      await tx.done;

      if (!skipDefaultInit) {
        // Reinitialize with default data
        await this.initializeDefaultData();
        this.logger.info('Database completely reset and reinitialized successfully', this.LOG_CONTEXT);
      } else {
        this.logger.info('Database completely reset (no default data initialized)', this.LOG_CONTEXT);
      }
    } catch (error) {
      this.logger.error('Error resetting database', error as Error, this.LOG_CONTEXT);
      throw new Error(`Failed to reset database: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async importDataWithPreservedIds(data: any): Promise<void> {
    await this.ensureInitialized();

    try {
      this.logger.info('Starting import with preserved IDs...', this.LOG_CONTEXT);

      // Validation: check for missing or empty arrays
      if (!data.pillars || !Array.isArray(data.pillars) || data.pillars.length === 0) {
        alert('Import failed: The JSON file does not contain any pillars.');
        throw new Error('Import failed: No pillars found in the imported data.');
      }
      if (!data.functionCapabilities || !Array.isArray(data.functionCapabilities) || data.functionCapabilities.length === 0) {
        alert('Import failed: The JSON file does not contain any function/capabilities.');
        throw new Error('Import failed: No function/capabilities found in the imported data.');
      }

      // Import in dependency order with preserved IDs
      const tx = this.getDatabase().transaction(['maturityStages', 'pillars', 'functionCapabilities', 'technologiesProcesses', 'assessmentResponses'], 'readwrite');

      // 1. Maturity Stages (independent)
      if (data.maturityStages && Array.isArray(data.maturityStages)) {
        for (const ms of data.maturityStages) {
          await tx.objectStore('maturityStages').put(ms);
        }
      }

      // 2. Pillars (independent)
      data.pillars.forEach((pillar: any, idx: number) => {
        if (pillar.order_index === undefined || pillar.order_index === null) {
          pillar.order_index = idx + 1;
        }
      });
      for (const pillar of data.pillars) {
        await tx.objectStore('pillars').put(pillar);
      }

      // 3. Function Capabilities (depend on pillars)
      data.functionCapabilities.forEach((fc: any, idx: number) => {
        if (fc.order_index === undefined || fc.order_index === null) {
          fc.order_index = idx + 1;
        }
      });
      for (const fc of data.functionCapabilities) {
        await tx.objectStore('functionCapabilities').put(fc);
      }

      // 4. Technologies/Processes (depend on function capabilities and maturity stages)
      if (data.technologiesProcesses && Array.isArray(data.technologiesProcesses)) {
        for (const tp of data.technologiesProcesses) {
          await tx.objectStore('technologiesProcesses').put(tp);
        }
      }

      // 5. Assessment Responses (depend on everything else)
      if (data.assessmentResponses && Array.isArray(data.assessmentResponses)) {
        for (const ar of data.assessmentResponses) {
          await tx.objectStore('assessmentResponses').put(ar);
        }
      }

      await tx.done;
      this.logger.info('Import with preserved IDs completed successfully', this.LOG_CONTEXT, {
        pillarCount: data.pillars?.length,
        fcCount: data.functionCapabilities?.length,
        stageCount: data.maturityStages?.length,
        techProcessCount: data.technologiesProcesses?.length,
        assessmentCount: data.assessmentResponses?.length
      });
    } catch (error) {
      this.logger.error('Error importing data with preserved IDs', error as Error, this.LOG_CONTEXT);
      throw new Error(`Failed to import data with preserved IDs: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  // Helper method to ensure database is initialized
  private async ensureInitialized(): Promise<void> {
    if (!this.isInitialized) {
      await this.initialize();
    }
  }

  // Helper method to safely get the database instance
  private getDatabase(): IDBPDatabase<ZtmmDB> {
    if (!this.db) {
      throw new Error('Database is not initialized. Call ensureInitialized() first.');
    }
    return this.db;
  }

  // Check if service is initialized
  isReady(): boolean {
    return this.isInitialized;
  }

  // ============================================================================
  // V2 MATURITY MODEL DATA ACCESS METHODS
  // ============================================================================

  // ProcessTechnologyGroup methods
  async getProcessTechnologyGroups(): Promise<ProcessTechnologyGroup[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAll('processTechnologyGroups');
  }

  async getProcessTechnologyGroupsByFunction(functionCapabilityId: number): Promise<ProcessTechnologyGroup[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAllFromIndex('processTechnologyGroups', 'by-function-capability', functionCapabilityId);
  }

  async getProcessTechnologyGroupsByType(type: 'Technology' | 'Process'): Promise<ProcessTechnologyGroup[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAllFromIndex('processTechnologyGroups', 'by-type', type);
  }

  async getProcessTechnologyGroupById(id: number): Promise<ProcessTechnologyGroup | undefined> {
    await this.ensureInitialized();
    return await this.getDatabase().get('processTechnologyGroups', id);
  }

  async addProcessTechnologyGroup(group: Omit<ProcessTechnologyGroup, 'id'>): Promise<number> {
    await this.ensureInitialized();
    return await this.getDatabase().add('processTechnologyGroups', group as ProcessTechnologyGroup);
  }

  async updateProcessTechnologyGroup(group: ProcessTechnologyGroup): Promise<void> {
    await this.ensureInitialized();
    await this.getDatabase().put('processTechnologyGroups', group);
  }

  async deleteProcessTechnologyGroup(id: number): Promise<void> {
    await this.ensureInitialized();
    const tx = this.getDatabase().transaction(['processTechnologyGroups', 'maturityStageImplementations', 'assessments', 'stageImplementationDetails'], 'readwrite');

    // Delete related data in cascade
    const implementations = await tx.objectStore('maturityStageImplementations').index('by-group').getAll(id);
    for (const impl of implementations) {
      await tx.objectStore('maturityStageImplementations').delete(impl.id);
    }

    const assessments = await tx.objectStore('assessments').index('by-group').getAll(id);
    for (const assessment of assessments) {
      // Delete stage implementation details
      const details = await tx.objectStore('stageImplementationDetails').index('by-assessment').getAll(assessment.id);
      for (const detail of details) {
        await tx.objectStore('stageImplementationDetails').delete(detail.id);
      }
      await tx.objectStore('assessments').delete(assessment.id);
    }

    await tx.objectStore('processTechnologyGroups').delete(id);
    await tx.done;
  }

  // MaturityStageImplementation methods
  async getMaturityStageImplementations(): Promise<MaturityStageImplementation[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAll('maturityStageImplementations');
  }

  async getMaturityStageImplementationsByGroup(groupId: number): Promise<MaturityStageImplementation[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAllFromIndex('maturityStageImplementations', 'by-group', groupId);
  }

  async getMaturityStageImplementationByGroupAndStage(groupId: number, stageId: number): Promise<MaturityStageImplementation | undefined> {
    await this.ensureInitialized();
    return await this.getDatabase().getFromIndex('maturityStageImplementations', 'by-group-stage', [groupId, stageId]);
  }

  async addMaturityStageImplementation(implementation: Omit<MaturityStageImplementation, 'id'>): Promise<number> {
    await this.ensureInitialized();
    return await this.getDatabase().add('maturityStageImplementations', implementation as MaturityStageImplementation);
  }

  async updateMaturityStageImplementation(implementation: MaturityStageImplementation): Promise<void> {
    await this.ensureInitialized();
    await this.getDatabase().put('maturityStageImplementations', implementation);
  }

  async deleteMaturityStageImplementation(id: number): Promise<void> {
    await this.ensureInitialized();
    await this.getDatabase().delete('maturityStageImplementations', id);
  }

  // Assessment methods (V2)
  async getAssessmentsV2(): Promise<Assessment[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAll('assessments');
  }

  async getAssessmentByGroup(groupId: number): Promise<Assessment | undefined> {
    await this.ensureInitialized();
    return await this.getDatabase().getFromIndex('assessments', 'by-group', groupId);
  }

  async getAssessmentsByAchievedStage(stageId: number): Promise<Assessment[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAllFromIndex('assessments', 'by-achieved-stage', stageId);
  }

  async getAssessmentsByStatus(status: AssessmentStatus): Promise<Assessment[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAllFromIndex('assessments', 'by-status', status);
  }

  async addAssessment(assessment: Omit<Assessment, 'id'>): Promise<number> {
    await this.ensureInitialized();
    return await this.getDatabase().add('assessments', assessment as Assessment);
  }

  async updateAssessment(assessment: Assessment): Promise<void> {
    await this.ensureInitialized();
    await this.getDatabase().put('assessments', assessment);
  }

  async deleteAssessment(id: number): Promise<void> {
    await this.ensureInitialized();
    const tx = this.getDatabase().transaction(['assessments', 'stageImplementationDetails'], 'readwrite');

    // Delete related stage implementation details
    const details = await tx.objectStore('stageImplementationDetails').index('by-assessment').getAll(id);
    for (const detail of details) {
      await tx.objectStore('stageImplementationDetails').delete(detail.id);
    }

    await tx.objectStore('assessments').delete(id);
    await tx.done;
  }

  // StageImplementationDetail methods
  async getStageImplementationDetails(): Promise<StageImplementationDetail[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAll('stageImplementationDetails');
  }

  async getStageImplementationDetailsByAssessment(assessmentId: number): Promise<StageImplementationDetail[]> {
    await this.ensureInitialized();
    return await this.getDatabase().getAllFromIndex('stageImplementationDetails', 'by-assessment', assessmentId);
  }

  async addStageImplementationDetail(detail: Omit<StageImplementationDetail, 'id'>): Promise<number> {
    await this.ensureInitialized();
    return await this.getDatabase().add('stageImplementationDetails', detail as StageImplementationDetail);
  }

  async updateStageImplementationDetail(detail: StageImplementationDetail): Promise<void> {
    await this.ensureInitialized();
    await this.getDatabase().put('stageImplementationDetails', detail);
  }

  async deleteStageImplementationDetail(id: number): Promise<void> {
    await this.ensureInitialized();
    await this.getDatabase().delete('stageImplementationDetails', id);
  }

  // Report summary (assessor's multiline note shown at the start of the report)
  private readonly REPORT_SUMMARY_KEY = 'reportSummary';

  async getReportSummary(): Promise<string> {
    await this.ensureInitialized();
    const record = await this.getDatabase().get('settings', this.REPORT_SUMMARY_KEY);
    return record?.value ?? '';
  }

  async saveReportSummary(summary: string): Promise<void> {
    await this.ensureInitialized();
    await this.getDatabase().put('settings', { key: this.REPORT_SUMMARY_KEY, value: summary });
  }

  // Bulk operations for V2 import
  async bulkImportV2Data(data: {
    processTechnologyGroups?: ProcessTechnologyGroup[];
    maturityStageImplementations?: MaturityStageImplementation[];
    assessments?: Assessment[];
    stageImplementationDetails?: StageImplementationDetail[];
  }): Promise<void> {
    await this.ensureInitialized();

    const tx = this.getDatabase().transaction(
      ['processTechnologyGroups', 'maturityStageImplementations', 'assessments', 'stageImplementationDetails'],
      'readwrite'
    );

    try {
      // Import ProcessTechnologyGroups
      if (data.processTechnologyGroups) {
        this.logger.info(`Importing ${data.processTechnologyGroups.length} ProcessTechnologyGroups`, this.LOG_CONTEXT);
        for (let i = 0; i < data.processTechnologyGroups.length; i++) {
          const group = data.processTechnologyGroups[i];
          try {
            await tx.objectStore('processTechnologyGroups').put(group);
          } catch (error) {
            this.logger.error(`Error importing ProcessTechnologyGroup at index ${i}`, error as Error, this.LOG_CONTEXT, { group });
            throw new Error(`Failed to import ProcessTechnologyGroup "${group.name}" (id: ${group.id}): ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }

      // Import MaturityStageImplementations
      if (data.maturityStageImplementations) {
        this.logger.info(`Importing ${data.maturityStageImplementations.length} MaturityStageImplementations`, this.LOG_CONTEXT);

        // Check for duplicates before importing
        const seen = new Map<string, MaturityStageImplementation>();
        const duplicates: { index: number; impl: MaturityStageImplementation; original: MaturityStageImplementation }[] = [];

        for (let i = 0; i < data.maturityStageImplementations.length; i++) {
          const impl = data.maturityStageImplementations[i];
          const key = `${impl.process_technology_group_id}-${impl.maturity_stage_id}`;

          if (seen.has(key)) {
            duplicates.push({ index: i, impl, original: seen.get(key)! });
          } else {
            seen.set(key, impl);
          }
        }

        if (duplicates.length > 0) {
          this.logger.error('DUPLICATE MaturityStageImplementations detected', undefined, this.LOG_CONTEXT, { duplicateCount: duplicates.length, duplicates: duplicates.map(d => ({
            index: d.index,
            id: d.impl.id,
            group_id: d.impl.process_technology_group_id,
            stage_id: d.impl.maturity_stage_id
          })) });

          throw new Error(
            `Cannot import: Found ${duplicates.length} duplicate MaturityStageImplementation(s) with the same (process_technology_group_id, maturity_stage_id) combination. ` +
            `The 'by-group-stage' index requires unique combinations. ` +
            `First duplicate: group_id=${duplicates[0].impl.process_technology_group_id}, stage_id=${duplicates[0].impl.maturity_stage_id}`
          );
        }

        for (let i = 0; i < data.maturityStageImplementations.length; i++) {
          const impl = data.maturityStageImplementations[i];
          try {
            await tx.objectStore('maturityStageImplementations').put(impl);
          } catch (error) {
            this.logger.error(`Error importing MaturityStageImplementation at index ${i}`, error as Error, this.LOG_CONTEXT, { impl });
            throw new Error(
              `Failed to import MaturityStageImplementation (id: ${impl.id}, group_id: ${impl.process_technology_group_id}, stage_id: ${impl.maturity_stage_id}): ` +
              `${error instanceof Error ? error.message : String(error)}`
            );
          }
        }
      }

      // Import Assessments
      if (data.assessments) {
        this.logger.info(`Importing ${data.assessments.length} Assessments`, this.LOG_CONTEXT);
        for (let i = 0; i < data.assessments.length; i++) {
          const assessment = data.assessments[i];
          try {
            await tx.objectStore('assessments').put(assessment);
          } catch (error) {
            this.logger.error(`Error importing Assessment at index ${i}`, error as Error, this.LOG_CONTEXT, { assessment });
            throw new Error(`Failed to import Assessment (id: ${assessment.id}, group_id: ${assessment.process_technology_group_id}): ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }

      // Import StageImplementationDetails
      if (data.stageImplementationDetails) {
        this.logger.info(`Importing ${data.stageImplementationDetails.length} StageImplementationDetails`, this.LOG_CONTEXT);
        for (let i = 0; i < data.stageImplementationDetails.length; i++) {
          const detail = data.stageImplementationDetails[i];
          try {
            await tx.objectStore('stageImplementationDetails').put(detail);
          } catch (error) {
            this.logger.error(`Error importing StageImplementationDetail at index ${i}`, error as Error, this.LOG_CONTEXT, { detail });
            throw new Error(`Failed to import StageImplementationDetail (id: ${detail.id}, assessment_id: ${detail.assessment_id}, stage_id: ${detail.maturity_stage_id}): ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }

      await tx.done;
      this.logger.info('V2 data imported successfully', this.LOG_CONTEXT);
    } catch (error) {
      this.logger.error('Error importing V2 data', error as Error, this.LOG_CONTEXT);
      throw error;
    }
  }
}
