import type { Component } from 'svelte';
import CustomField from './custom-fields/CustomField.svelte';

export const fieldComponentRegistry: Record<string, Component> = {
  CustomField,
};
