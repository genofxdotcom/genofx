/**
 * Dynamic Connector Node Component
 * Generates workflow nodes dynamically based on connector metadata
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { AlertCircleIcon as AlertCircle, Loading03Icon as Loader2 } from '@hugeicons/core-free-icons';
import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuthFetch } from '@/hooks/useAuthFetch';

export interface ConnectorMetadata {
  id: string;
  name: string;
  description: string;
  icon?: string;
  scopes?: string[];
  inputSchema?: Record<string, any>;
  outputSchema?: Record<string, any>;
}

export interface DynamicConnectorNodeProps {
  connectorId: string;
  onInputChange?: (inputs: Record<string, any>) => void;
  onOutputChange?: (outputs: Record<string, any>) => void;
  className?: string;
}

export function DynamicConnectorNode({
  connectorId,
  onInputChange,
  onOutputChange,
  className = ''
}: DynamicConnectorNodeProps) {
  const authFetch = useAuthFetch();
  const [metadata, setMetadata] = useState<ConnectorMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inputs, setInputs] = useState<Record<string, any>>({});
  const [outputs, setOutputs] = useState<Record<string, any>>({});

  useEffect(() => {
    fetchConnectorMetadata();
  }, [connectorId]);

  const fetchConnectorMetadata = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await authFetch(`/api/connectors/${connectorId}/metadata`);

      if (!response.ok) {
        throw new Error('Failed to fetch connector metadata');
      }

      const data = await response.json();
      setMetadata(data);

      // Initialize inputs and outputs based on schema
      if (data.inputSchema) {
        const initialInputs: Record<string, any> = {};
        Object.keys(data.inputSchema.properties || {}).forEach(key => {
          initialInputs[key] = '';
        });
        setInputs(initialInputs);
      }

      if (data.outputSchema) {
        const initialOutputs: Record<string, any> = {};
        Object.keys(data.outputSchema.properties || {}).forEach(key => {
          initialOutputs[key] = '';
        });
        setOutputs(initialOutputs);
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      setError(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (key: string, value: any) => {
    const newInputs = { ...inputs, [key]: value };
    setInputs(newInputs);
    onInputChange?.(newInputs);
  };

  const handleOutputChange = (key: string, value: any) => {
    const newOutputs = { ...outputs, [key]: value };
    setOutputs(newOutputs);
    onOutputChange?.(newOutputs);
  };

  const renderInputField = (key: string, schema: any) => {
    const type = schema.type || 'string';
    const value = inputs[key] || '';

    switch (type) {
      case 'string':
        return (
          <Input
            key={key}
            placeholder={schema.description || key}
            value={value}
            onChange={e => handleInputChange(key, e.target.value)}
            className="text-sm"
          />
        );

      case 'number':
        return (
          <Input
            key={key}
            type="number"
            placeholder={schema.description || key}
            value={value}
            onChange={e => handleInputChange(key, parseFloat(e.target.value))}
            className="text-sm"
          />
        );

      case 'boolean':
        return (
          <div key={key} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={value}
              onChange={e => handleInputChange(key, e.target.checked)}
              className="rounded"
            />
            <label className="text-sm text-muted-foreground">{key}</label>
          </div>
        );

      case 'select':
        return (
          <Select value={value} onValueChange={v => handleInputChange(key, v)}>
            <SelectTrigger className="text-sm">
              <SelectValue placeholder={schema.description || key} />
            </SelectTrigger>
            <SelectContent>
              {schema.enum?.map((option: string) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );

      default:
        return (
          <Input
            key={key}
            placeholder={schema.description || key}
            value={value}
            onChange={e => handleInputChange(key, e.target.value)}
            className="text-sm"
          />
        );
    }
  };

  if (loading) {
    return (
      <Card className={className}>
        <CardContent className="pt-6 flex justify-center">
          <HugeiconsIcon icon={Loader2} className="w-6 h-6 animate-spin text-muted-foreground"  />
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className={className}>
        <CardContent className="pt-6">
          <div className="flex gap-2 text-red-600">
            <HugeiconsIcon icon={AlertCircle} className="w-5 h-5 flex-shrink-0"  />
            <p className="text-sm">{error}</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!metadata) {
    return null;
  }

  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex items-center gap-2">
          {metadata.icon && (
            <img
              src={metadata.icon}
              alt={metadata.name}
              className="w-6 h-6 rounded"
            />
          )}
          <div>
            <CardTitle className="text-base">{metadata.name}</CardTitle>
            {metadata.description && (
              <p className="text-xs text-muted-foreground mt-1">
                {metadata.description}
              </p>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Scopes */}
        {metadata.scopes && metadata.scopes.length > 0 && (
          <div>
            <p className="text-sm font-medium mb-2">Permissions</p>
            <div className="flex flex-wrap gap-1">
              {metadata.scopes.map(scope => (
                <span
                  key={scope}
                  className="text-xs bg-muted px-2 py-1 rounded"
                >
                  {scope}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Input Fields */}
        {metadata.inputSchema && Object.keys(metadata.inputSchema.properties || {}).length > 0 && (
          <div>
            <p className="text-sm font-medium mb-3">Input Parameters</p>
            <div className="space-y-2">
              {Object.entries(metadata.inputSchema.properties || {}).map(
                ([key, schema]: [string, any]) => (
                  <div key={key}>
                    <label className="text-xs text-muted-foreground block mb-1">
                      {key}
                      {metadata.inputSchema.required?.includes(key) && (
                        <span className="text-red-500 ml-1">*</span>
                      )}
                    </label>
                    {renderInputField(key, schema)}
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {/* Output Fields */}
        {metadata.outputSchema && Object.keys(metadata.outputSchema.properties || {}).length > 0 && (
          <div>
            <p className="text-sm font-medium mb-3">Output Fields</p>
            <div className="space-y-2">
              {Object.entries(metadata.outputSchema.properties || {}).map(
                ([key, schema]: [string, any]) => (
                  <div key={key} className="text-xs">
                    <p className="text-muted-foreground">{key}</p>
                    <p className="text-xs text-muted-foreground/70">
                      {(schema as any).description || (schema as any).type}
                    </p>
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {/* Test Button */}
        <Button className="w-full" variant="outline" size="sm">
          Test Connection
        </Button>
      </CardContent>
    </Card>
  );
}
