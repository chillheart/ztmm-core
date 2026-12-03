import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReportSummaryComponent } from './report-summary.component';

describe('ReportSummaryComponent', () => {
  let component: ReportSummaryComponent;
  let fixture: ComponentFixture<ReportSummaryComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ReportSummaryComponent] }).compileComponents();
    fixture = TestBed.createComponent(ReportSummaryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should load the provided summary into the draft without marking it dirty', () => {
    component.summary = 'Existing\nnote';
    expect(component.draft).toBe('Existing\nnote');
    expect(component.dirty).toBeFalse();
  });

  it('should emit the draft on save and clear dirty state', () => {
    const emitted: string[] = [];
    component.summarySaved.subscribe(v => emitted.push(v));
    component.onDraftChange('Line 1\nLine 2');
    expect(component.dirty).toBeTrue();
    component.save();
    expect(emitted).toEqual(['Line 1\nLine 2']);
    expect(component.dirty).toBeFalse();
    expect(component.saved).toBeTrue();
  });

  it('should not emit when nothing changed', () => {
    const spy = jasmine.createSpy('saved');
    component.summarySaved.subscribe(spy);
    component.save();
    expect(spy).not.toHaveBeenCalled();
  });

  it('should save when the textarea loses focus', async () => {
    const spy = jasmine.createSpy('saved');
    component.summarySaved.subscribe(spy);
    const textarea: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
    textarea.value = 'typed';
    textarea.dispatchEvent(new Event('input'));
    textarea.dispatchEvent(new Event('blur'));
    expect(spy).toHaveBeenCalledWith('typed');
  });
});
