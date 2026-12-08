"use client";

import { type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes, forwardRef } from "react";
import styles from "./FormField.module.css";

type BaseFieldProps = {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
};

export type InputProps = BaseFieldProps & InputHTMLAttributes<HTMLInputElement>;
export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, hint, error, required, disabled, className, id, ...props }, ref) => {
    const fieldId = id || label.toLowerCase().replace(/\s+/g, "-");
    const errorId = error ? `${fieldId}-error` : undefined;
    const hintId = hint ? `${fieldId}-hint` : undefined;

    return (
      <div className={`${styles.field} ${error ? styles.hasError : ""} ${className}`}>
        <label htmlFor={fieldId} className={styles.label}>
          {label}
          {required && <span className={styles.required} aria-hidden="true">*</span>}
        </label>
        <input
          ref={ref}
          id={fieldId}
          className={styles.input}
          disabled={disabled}
          aria-invalid={error ? "true" : "false"}
          aria-describedby={`${errorId || ""} ${hintId || ""}`.trim() || undefined}
          {...props}
        />
        {error && <p id={errorId} className={styles.error} role="alert">{error}</p>}
        {hint && !error && <p id={hintId} className={styles.hint}>{hint}</p>}
      </div>
    );
  }
);
Input.displayName = "Input";

export type SelectProps = BaseFieldProps & SelectHTMLAttributes<HTMLSelectElement> & {
  options: { value: string; label: string }[];
  placeholder?: string;
};
export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, hint, error, required, disabled, className, options, placeholder, id, ...props }, ref) => {
    const fieldId = id || label.toLowerCase().replace(/\s+/g, "-");
    const errorId = error ? `${fieldId}-error` : undefined;
    const hintId = hint ? `${fieldId}-hint` : undefined;

    return (
      <div className={`${styles.field} ${error ? styles.hasError : ""} ${className}`}>
        <label htmlFor={fieldId} className={styles.label}>
          {label}
          {required && <span className={styles.required} aria-hidden="true">*</span>}
        </label>
        <select
          ref={ref}
          id={fieldId}
          className={styles.select}
          disabled={disabled}
          aria-invalid={error ? "true" : "false"}
          aria-describedby={`${errorId || ""} ${hintId || ""}`.trim() || undefined}
          {...props}
        >
          {placeholder && <option value="" disabled>{placeholder}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {error && <p id={errorId} className={styles.error} role="alert">{error}</p>}
        {hint && !error && <p id={hintId} className={styles.hint}>{hint}</p>}
      </div>
    );
  }
);
Select.displayName = "Select";

export type TextareaProps = BaseFieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>;
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, hint, error, required, disabled, className, id, ...props }, ref) => {
    const fieldId = id || label.toLowerCase().replace(/\s+/g, "-");
    const errorId = error ? `${fieldId}-error` : undefined;
    const hintId = hint ? `${fieldId}-hint` : undefined;

    return (
      <div className={`${styles.field} ${error ? styles.hasError : ""} ${className}`}>
        <label htmlFor={fieldId} className={styles.label}>
          {label}
          {required && <span className={styles.required} aria-hidden="true">*</span>}
        </label>
        <textarea
          ref={ref}
          id={fieldId}
          className={styles.textarea}
          disabled={disabled}
          aria-invalid={error ? "true" : "false"}
          aria-describedby={`${errorId || ""} ${hintId || ""}`.trim() || undefined}
          {...props}
        />
        {error && <p id={errorId} className={styles.error} role="alert">{error}</p>}
        {hint && !error && <p id={hintId} className={styles.hint}>{hint}</p>}
      </div>
    );
  }
);
Textarea.displayName = "Textarea";

type CheckboxProps = BaseFieldProps & {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};
export function Checkbox({ label, hint, error, disabled, id, checked, onChange, className }: CheckboxProps) {
  const fieldId = id || label.toLowerCase().replace(/\s+/g, "-");
  const errorId = error ? `${fieldId}-error` : undefined;
  const hintId = hint ? `${fieldId}-hint` : undefined;

  return (
    <div className={`${styles.field} ${styles.fieldCheckbox} ${error ? styles.hasError : ""} ${className}`}>
      <label htmlFor={fieldId} className={styles.checkboxLabel}>
        <input
          type="checkbox"
          id={fieldId}
          className={styles.checkbox}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          disabled={disabled}
          aria-invalid={error ? "true" : "false"}
          aria-describedby={`${errorId || ""} ${hintId || ""}`.trim() || undefined}
        />
        <span className={styles.checkboxText}>{label}</span>
      </label>
      {error && <p id={errorId} className={styles.error} role="alert">{error}</p>}
      {hint && !error && <p id={hintId} className={styles.hint}>{hint}</p>}
    </div>
  );
}

export type RadioGroupProps = BaseFieldProps & {
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
};
export function RadioGroup({ label, hint, error, required, disabled, name, value, onChange, options, className }: RadioGroupProps) {
  const errorId = error ? `${name}-error` : undefined;
  const hintId = hint ? `${name}-hint` : undefined;

  return (
    <fieldset className={`${styles.field} ${styles.fieldRadioGroup} ${error ? styles.hasError : ""} ${className}`}>
      <legend className={styles.label}>
        {label}
        {required && <span className={styles.required} aria-hidden="true">*</span>}
      </legend>
      <div className={styles.radioGroup}>
        {options.map((option) => (
          <label key={option.value} className={styles.radioLabel}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={(e) => onChange(e.target.value)}
              disabled={disabled}
              className={styles.radio}
            />
            <span className={styles.radioText}>{option.label}</span>
          </label>
        ))}
      </div>
      {error && <p id={errorId} className={styles.error} role="alert">{error}</p>}
      {hint && !error && <p id={hintId} className={styles.hint}>{hint}</p>}
    </fieldset>
  );
}