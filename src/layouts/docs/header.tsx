'use client';

import { useState, type ReactNode } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Alert, Avatar, Box, Breadcrumbs, Button, Menu, MenuItem, Stack, Typography
} from '@mui/material';
import OpenInNew from '@mui/icons-material/OpenInNew';
import { authClient } from '@/lib/auth/client';

type PageHeaderProps = {
  title: string;
  section?: string;
  breadcrumbTitle?: string;
  onPresentation?: () => void;
  actions?: ReactNode;
  contentMaxWidth?: number | 'none';
};

/**
 * Follows the Devias Kit PRO two-tier layout:
 * 64px navigation bar (16px horizontal inset), then the page heading and
 * contextual actions (24px horizontal inset, aligned with the page body).
 */
export function PageHeader({
  title,
  section,
  breadcrumbTitle = title,
  onPresentation,
  actions,
  contentMaxWidth = 'none'
}: PageHeaderProps) {
  const { data: session, isPending } = authClient.useSession();
  const router = useRouter();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [signOutError, setSignOutError] = useState(false);

  async function signOut() {
    setAnchor(null);
    setSignOutError(false);
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message);
      router.replace('/account/sign-in');
      router.refresh();
    } catch {
      setSignOutError(true);
    }
  }

  return (
    <Box component="header" sx={{ flexShrink: 0 }}>
      <Box
        sx={{
          height: 64,
          minHeight: 64,
          pl: { xs: 'calc(16px + var(--navigation-opener-offset, 0px))', md: 'calc(24px + var(--navigation-opener-offset, 0px))' },
          pr: 2,
          borderBottom: 1,
          borderColor: 'divider',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          bgcolor: 'background.default'
        }}
      >
        <Breadcrumbs
          aria-label="Breadcrumb"
          separator="/"
          sx={{
            minWidth: 0,
            ml: contentMaxWidth === 'none' ? 0 : { md: `max(0px, calc((100% - ${contentMaxWidth}px) / 2))` },
            fontSize: 14,
            '& .MuiBreadcrumbs-separator': { mx: 1.25, color: 'divider' }
          }}
        >
          {section?.split(' / ').map((part, index) => (
            <Typography key={index} component="span" sx={{ fontSize: 'inherit' }}>
              {part}
            </Typography>
          ))}
          <Typography component="span" aria-current="page" sx={{ fontSize: 'inherit', color: 'text.primary' }}>
            {breadcrumbTitle}
          </Typography>
        </Breadcrumbs>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexShrink: 0, '& .MuiButton-root': { fontSize: 14 } }}>
          {onPresentation && (
            <Button size="small" startIcon={<OpenInNew />} onClick={onPresentation}>
              Presentation
            </Button>
          )}
          {isPending ? (
            <Box sx={{ width: 64, height: 32 }} />
          ) : session?.user ? (
            <Button
              aria-label="Profile menu"
              aria-haspopup="menu"
              aria-expanded={Boolean(anchor)}
              onClick={(event) => setAnchor(event.currentTarget)}
              sx={{ minWidth: 0, px: 0.5 }}
            >
              <Avatar sx={{ width: 32, height: 32, fontSize: 12 }}>
                {session.user.name?.slice(0, 2).toUpperCase() || 'U'}
              </Avatar>
            </Button>
          ) : (
            <Button component={NextLink} href="/account/sign-in" size="small">
              Sign in
            </Button>
          )}
        </Stack>
        <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
          <MenuItem component={NextLink} href="/account" onClick={() => setAnchor(null)}>Account</MenuItem>
          <MenuItem component={NextLink} href="/account/sketches" onClick={() => setAnchor(null)}>My Sketches</MenuItem>
          <MenuItem onClick={() => void signOut()}>Sign out</MenuItem>
        </Menu>
      </Box>
      <Box
        sx={{
          width: '100%',
          maxWidth: contentMaxWidth,
          mx: 'auto',
          boxSizing: 'border-box',
          px: { xs: 2, md: 3 },
          pt: 3,
          pb: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          flexWrap: 'wrap'
        }}
      >
        <Typography component="h1" variant="h1" sx={{ minWidth: 0 }}>
          {title}
        </Typography>
        {actions && (
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', flexShrink: 0 }}
          >
            {actions}
          </Stack>
        )}
      </Box>
      {signOutError && (
        <Alert severity="error" onClose={() => setSignOutError(false)}>
          Unable to sign out. Please try again.
        </Alert>
      )}
    </Box>
  );
}
