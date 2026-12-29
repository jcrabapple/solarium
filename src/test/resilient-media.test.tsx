import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoMastodonClient } from '../api/mockClient';
import type { MediaAttachment, PreviewCard } from '../api/types';
import { AppProvider, useAppActions } from '../state/AppContext';
import { ResilientImage } from '../components/ResilientImage';
import { LinkPreviewCard } from '../components/LinkPreviewCard';
import { MediaGrid } from '../components/MediaGrid';
import { MediaLightbox } from '../components/MediaLightbox';

describe('Resilient media primitives', () => {
  describe('mockClient SVG XML escaping', () => {
    it('emits well-formed XML for Mira Lindqvist demo images including ampersands', async () => {
      const client = new DemoMastodonClient();
      const home = await client.getTimeline('home');
      const miraPost = home.find((s) => s.id === 'st-media');
      expect(miraPost).toBeDefined();
      expect(miraPost!.media_attachments).toHaveLength(2);

      for (const att of miraPost!.media_attachments) {
        expect(att.url.startsWith('data:image/svg+xml;utf8,')).toBe(true);
        const svgMarkup = decodeURIComponent(att.url.slice('data:image/svg+xml;utf8,'.length));
        const doc = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml');
        expect(doc.querySelector('parsererror')).toBeNull();
        expect(doc.documentElement.tagName.toLowerCase()).toBe('svg');
      }

      const secondSvg = decodeURIComponent(
        miraPost!.media_attachments[1].url.slice('data:image/svg+xml;utf8,'.length),
      );
      expect(secondSvg).toContain('Still water &amp; slate hills');
    });
  });

  describe('ResilientImage', () => {
    it('shows a loading skeleton, transitions to loaded, and recovers from errors via Retry', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <ResilientImage
          src="https://cdn.example.invalid/photo.jpg"
          alt="Mountain sunrise"
          retryLabel="Retry loading photo"
        />,
      );

      // Initially loading with skeleton
      expect(container.querySelector('.resilient-img-skeleton')).not.toBeNull();
      const img = screen.getByAltText('Mountain sunrise');
      expect(img).not.toHaveClass('is-loaded');

      // Simulate load error
      fireEvent.error(img);
      expect(screen.getByText('Image unavailable')).toBeInTheDocument();
      expect(container.querySelector('img')).toBeNull();

      // Click Retry -> returns to loading state with a fresh img element
      const retryBtn = screen.getByRole('button', { name: 'Retry loading photo' });
      await user.click(retryBtn);
      expect(container.querySelector('.resilient-img-skeleton')).not.toBeNull();

      const retriedImg = screen.getByAltText('Mountain sunrise');
      fireEvent.load(retriedImg);
      expect(retriedImg).toHaveClass('is-loaded');
      expect(container.querySelector('.resilient-img-skeleton')).toBeNull();
    });
  });

  describe('LinkPreviewCard', () => {
    it('reserves explicit dimensions from card.width and card.height and defaults to 16 / 9', () => {
      const cardWithDims: PreviewCard = {
        url: 'https://example.invalid/article',
        title: 'With Dimensions',
        description: 'Article summary',
        type: 'link',
        provider_name: 'Example Press',
        image: 'https://cdn.example.invalid/banner.jpg',
        width: 1200,
        height: 630,
      };
      const { container, rerender } = render(<LinkPreviewCard card={cardWithDims} />);
      const mediaFrame = container.querySelector('.preview-card-media') as HTMLElement;
      expect(mediaFrame).not.toBeNull();
      expect(mediaFrame.style.aspectRatio).toBe('1200 / 630');

      const img = container.querySelector('img.preview-card-img');
      expect(img).toHaveAttribute('width', '1200');
      expect(img).toHaveAttribute('height', '630');

      const cardWithoutDims: PreviewCard = {
        ...cardWithDims,
        title: 'Default Aspect',
        width: undefined,
        height: undefined,
      };
      rerender(<LinkPreviewCard card={cardWithoutDims} />);
      const defaultMediaFrame = container.querySelector('.preview-card-media') as HTMLElement;
      expect(defaultMediaFrame.style.aspectRatio).toBe('16 / 9');
    });

    it('collapses cleanly to a compact domain badge when the preview image fails to load', () => {
      const card: PreviewCard = {
        url: 'https://a11y.cafe/timelines',
        title: 'Designing Accessible Timelines',
        description: 'Stable layout patterns',
        type: 'link',
        provider_name: 'a11y.cafe',
        image: 'https://cdn.example.invalid/broken-banner.jpg',
      };
      const { container } = render(<LinkPreviewCard card={card} />);
      const img = container.querySelector('img.preview-card-img') as HTMLImageElement;
      expect(img).not.toBeNull();

      fireEvent.error(img);

      expect(container.querySelector('.preview-card-media')).toBeNull();
      const badge = container.querySelector('.preview-card-domain-badge');
      expect(badge).not.toBeNull();
      expect(badge).toHaveTextContent('a11y.cafe');
      expect(screen.getByText('Designing Accessible Timelines')).toBeInTheDocument();
    });
  });

  describe('MediaGrid', () => {
    it('renders 3-image grid with spanning left hero CSS rule, focal points, and unobstructed ALT badge on error', async () => {
      const user = userEvent.setup();
      const attachments: MediaAttachment[] = [
        {
          id: 'm1',
          type: 'image',
          url: 'https://cdn.example.invalid/1.jpg',
          preview_url: 'https://cdn.example.invalid/1-thumb.jpg',
          description: 'Lead sunrise photo',
          meta: { focus: { x: 0.2, y: 0.1 } },
        },
        {
          id: 'm2',
          type: 'image',
          url: 'https://cdn.example.invalid/2.jpg',
          preview_url: 'https://cdn.example.invalid/2-thumb.jpg',
          description: 'Coastal water reflection',
        },
        {
          id: 'm3',
          type: 'image',
          url: 'https://cdn.example.invalid/3.jpg',
          preview_url: 'https://cdn.example.invalid/3-thumb.jpg',
          description: 'Third ridge panorama',
        },
      ];

      const { container } = render(
        <AppProvider>
          <MediaGrid attachments={attachments} />
        </AppProvider>,
      );

      expect(container.querySelector('.media-grid.media-grid-3')).not.toBeNull();
      const imgs = container.querySelectorAll('img');
      expect(imgs).toHaveLength(3);
      // Preserves focal point positioning
      expect((imgs[0] as HTMLImageElement).style.objectPosition).toBe('60% 45%');

      // Simulate error on third tile
      fireEvent.error(imgs[2]);

      expect(screen.getByText('Image unavailable')).toBeInTheDocument();
      const retryBtn = screen.getByRole('button', { name: 'Retry loading image 3' });
      expect(retryBtn).toBeInTheDocument();
      // Ensure Retry button is NOT nested inside another button
      expect(retryBtn.parentElement?.closest('button')).toBeNull();

      // ALT badge for attachment 3 remains present and functional
      const altBtn = screen.getByRole('button', { name: /ALT description for attachment 3/i });
      await user.click(altBtn);
      expect(screen.getByText('Third ridge panorama')).toBeInTheDocument();

      // Clicking Retry restores the image element
      await user.click(retryBtn);
      expect(container.querySelectorAll('img')).toHaveLength(3);
      expect(screen.queryByText('Image unavailable')).toBeNull();

      // Verify CSS rule for spanning first tile in .media-grid-3
      const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf-8');
      expect(css).toMatch(/\.media-grid-3\s+\.media-tile:first-child\s*\{[^}]*grid-row:\s*1\s*\/\s*span\s*2/);
    });
  });

  describe('MediaLightbox', () => {
    const LightboxHarness: React.FC<{ media: MediaAttachment[]; initialIndex?: number }> = ({
      media,
      initialIndex = 0,
    }) => {
      const { openLightbox } = useAppActions();
      return (
        <>
          <button type="button" onClick={() => openLightbox(media, initialIndex)}>
            Open viewer
          </button>
          <MediaLightbox />
        </>
      );
    };

    it('shows preview_url placeholder while loading, indicates loading on Prev/Next, and offers Retry + Open original on failure', async () => {
      const user = userEvent.setup();
      const media: MediaAttachment[] = [
        {
          id: 'lb-1',
          type: 'image',
          url: 'https://cdn.example.invalid/full-1.jpg',
          preview_url: 'https://cdn.example.invalid/preview-1.jpg',
          description: 'First image',
        },
        {
          id: 'lb-2',
          type: 'image',
          url: 'https://cdn.example.invalid/full-2.jpg',
          preview_url: 'https://cdn.example.invalid/preview-2.jpg',
          description: 'Second image',
        },
      ];

      const { container } = render(
        <AppProvider>
          <LightboxHarness media={media} />
        </AppProvider>,
      );

      await user.click(screen.getByRole('button', { name: 'Open viewer' }));

      // Immediately shows preview_url placeholder and loading indicator while full image loads
      const previewImg = container.querySelector('img.lightbox-preview-img') as HTMLImageElement;
      expect(previewImg).not.toBeNull();
      expect(previewImg).toHaveAttribute('src', 'https://cdn.example.invalid/preview-1.jpg');
      expect(screen.getByText('Loading image…')).toBeInTheDocument();

      // Finish loading first image
      const fullImg1 = screen.getByAltText('First image');
      fireEvent.load(fullImg1);
      expect(screen.queryByText('Loading image…')).toBeNull();
      expect(container.querySelector('img.lightbox-preview-img')).toBeNull();

      // Navigate Next -> shows loading indicator and preview_url for second image
      await user.click(screen.getByRole('button', { name: 'Next media' }));
      await waitFor(() => {
        expect(screen.getByText('2 / 2')).toBeInTheDocument();
      });
      expect(screen.getByText('Loading image…')).toBeInTheDocument();
      expect(container.querySelector('img.lightbox-preview-img')).toHaveAttribute(
        'src',
        'https://cdn.example.invalid/preview-2.jpg',
      );

      // Simulate error on second full image
      const fullImg2 = screen.getByAltText('Second image');
      fireEvent.error(fullImg2);

      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('Image unavailable')).toBeInTheDocument();
      const openOriginal = screen.getByRole('link', { name: /Open original/i });
      expect(openOriginal).toHaveAttribute('href', 'https://cdn.example.invalid/full-2.jpg');
      expect(openOriginal).toHaveAttribute('target', '_blank');
      expect(openOriginal).toHaveAttribute('rel', 'noopener noreferrer');

      // Click Retry -> attempts reload and succeeds on load
      await user.click(screen.getByRole('button', { name: 'Retry loading full image' }));
      expect(screen.getByText('Loading image…')).toBeInTheDocument();
      const retriedFullImg2 = screen.getByAltText('Second image');
      fireEvent.load(retriedFullImg2);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByText('Loading image…')).toBeNull();

      // Keyboard navigation still works (ArrowLeft returns to image 1)
      fireEvent.keyDown(window, { key: 'ArrowLeft' });
      await waitFor(() => {
        expect(screen.getByText('1 / 2')).toBeInTheDocument();
      });
    });

    it('omits Open original link when the attachment URL uses an unsafe scheme', async () => {
      const user = userEvent.setup();
      const media: MediaAttachment[] = [
        {
          id: 'lb-unsafe',
          type: 'image',
          url: 'javascript:alert(1)',
          preview_url: null,
          description: 'Unsafe media',
        },
      ];

      render(
        <AppProvider>
          <LightboxHarness media={media} />
        </AppProvider>,
      );

      await user.click(screen.getByRole('button', { name: 'Open viewer' }));
      fireEvent.error(screen.getByAltText('Unsafe media'));
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry loading full image' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Open original/i })).toBeNull();
    });
  });
});
