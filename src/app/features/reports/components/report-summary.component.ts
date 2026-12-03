import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

/**
 * Assessor-authored summary shown at the start of the report.
 * Edits are emitted on blur (and via the Save button); the parent persists them.
 */
@Component({
  selector: 'app-report-summary',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="card mb-4" id="report-summary">
      <div class="card-header d-flex justify-content-between align-items-center">
        <h5 class="mb-0">
          <i class="bi bi-journal-text text-primary me-2"></i>Assessor Summary
        </h5>
        <span *ngIf="saved" class="text-success small" role="status">
          <i class="bi bi-check-circle me-1"></i>Saved
        </span>
      </div>
      <div class="card-body">
        <label for="report-summary-input" class="form-label text-muted small">
          Summarize the assessment. This appears at the beginning of exported HTML reports.
        </label>
        <textarea
          id="report-summary-input"
          class="form-control"
          rows="5"
          maxlength="5000"
          placeholder="Enter a summary of the assessment findings, scope, and key recommendations..."
          [ngModel]="draft"
          (ngModelChange)="onDraftChange($event)"
          (blur)="save()"></textarea>
        <div class="d-flex justify-content-between align-items-center mt-2">
          <small class="text-muted">{{ draft.length }} / 5000</small>
          <button type="button" class="btn btn-primary btn-sm"
                  (click)="save()" [disabled]="!dirty">
            <i class="bi bi-save me-1"></i>Save Summary
          </button>
        </div>
      </div>
    </div>
  `
})
export class ReportSummaryComponent {
  @Input() set summary(value: string) {
    this.draft = value ?? '';
    this.lastSaved = this.draft;
  }
  @Output() summarySaved = new EventEmitter<string>();

  draft = '';
  saved = false;
  private lastSaved = '';

  get dirty(): boolean {
    return this.draft !== this.lastSaved;
  }

  onDraftChange(value: string): void {
    this.draft = value;
    this.saved = false;
  }

  save(): void {
    if (!this.dirty) return;
    this.lastSaved = this.draft;
    this.saved = true;
    this.summarySaved.emit(this.draft);
  }
}
