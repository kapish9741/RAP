// tsx in dev only applies the server's tsconfig inside apps/server, so pin the JSX runtime here.
/** @jsxRuntime automatic @jsxImportSource react */
import {
  Body,
  Button,
  Container,
  Head,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from '@react-email/components';
import type { ReactNode } from 'react';

const font = "-apple-system, 'Segoe UI', Roboto, 'Noto Sans Devanagari', Arial, sans-serif";

/** Neutral transactional layout: no images, no tracking pixels, readable as plain text. */
export function EmailLayout({
  lang,
  preview,
  children,
  footer,
}: {
  lang: string;
  preview: string;
  children: ReactNode;
  footer: string;
}) {
  return (
    <Html lang={lang}>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: '#fafafa', fontFamily: font, color: '#18181b', margin: 0 }}>
        <Container
          style={{
            maxWidth: 520,
            margin: '0 auto',
            padding: '32px 24px',
            backgroundColor: '#ffffff',
            border: '1px solid #e4e4e7',
            borderRadius: 12,
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: 600, margin: '0 0 24px' }}>Roadside</Text>
          {children}
          <Hr style={{ borderColor: '#e4e4e7', margin: '24px 0' }} />
          <Text style={{ fontSize: 12, color: '#71717a', margin: 0 }}>{footer}</Text>
        </Container>
      </Body>
    </Html>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  return <Text style={{ fontSize: 15, lineHeight: '24px', margin: '0 0 16px' }}>{children}</Text>;
}

export function Action({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: '8px 0 16px' }}>
      <Button
        href={href}
        style={{
          backgroundColor: '#18181b',
          color: '#fafafa',
          borderRadius: 8,
          padding: '12px 18px',
          fontSize: 14,
          fontWeight: 600,
        }}
      >
        {children}
      </Button>
    </Section>
  );
}

export function Lines({ rows }: { rows: Array<[string, string]> }) {
  return (
    <Section style={{ margin: '0 0 16px' }}>
      {rows.map(([label, value], i) => (
        <Text
          key={i}
          style={{
            fontSize: 14,
            margin: '0 0 6px',
            display: 'flex',
            justifyContent: 'space-between',
          }}
        >
          <span>{label}</span>
          <span
            style={{
              fontVariantNumeric: 'tabular-nums',
              fontWeight: i === rows.length - 1 ? 600 : 400,
            }}
          >
            {value}
          </span>
        </Text>
      ))}
    </Section>
  );
}
