import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Megaphone,
  Package,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  InlineBanner,
  Input,
  Select,
  Skeleton,
  Surface,
  Textarea,
} from '../../components/ui/primitives.tsx';
import { avinnaApi } from '../../lib/api-client.ts';
import { formatShortDate, readFileAsDataUrl } from '../../lib/utils.ts';
import type { AdCampaignRecord, AdProductRecord, AdScenePlan } from '../../shared/types.ts';

export function AdvertisingStudioView() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'campaigns' | 'products'>('campaigns');
  const [banner, setBanner] = useState<{ tone: 'error' | 'success' | 'info'; title: string; message: string } | null>(null);

  // Product state
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState('Consumer Tech');
  const [prodDesc, setProdDesc] = useState('');
  const [prodBrandNotes, setProdBrandNotes] = useState('');
  const [prodAudience, setProdAudience] = useState('');
  const [editingProd, setEditingProd] = useState<AdProductRecord | null>(null);
  const [pendingDeleteProd, setPendingDeleteProd] = useState<AdProductRecord | null>(null);

  // Campaign state
  const [campName, setCampName] = useState('');
  const [campObjective, setCampObjective] = useState('');
  const [campFormat, setCampFormat] = useState<'image' | 'video' | 'multi'>('multi');
  const [campProjectId, setCampProjectId] = useState('');
  const [campProductId, setCampProductId] = useState('');
  const [campCharacterId, setCampCharacterId] = useState('');
  const [campOutfitId, setCampOutfitId] = useState('');
  const [campLocationId, setCampLocationId] = useState('');
  const [campBrief, setCampBrief] = useState('');
  const [campScript, setCampScript] = useState('');
  const [campCta, setCampCta] = useState('');
  const [selectedCampaign, setSelectedCampaign] = useState<AdCampaignRecord | null>(null);
  const [pendingDeleteCamp, setPendingDeleteCamp] = useState<AdCampaignRecord | null>(null);

  // Scene addition inside selected campaign
  const [sceneTitle, setSceneTitle] = useState('');
  const [sceneVisualPrompt, setSceneVisualPrompt] = useState('');
  const [scenePlacement, setScenePlacement] = useState('');
  const [sceneCopy, setSceneCopy] = useState('');

  const productsQuery = useQuery({ queryKey: ['ad-products'], queryFn: avinnaApi.listAdProducts });
  const campaignsQuery = useQuery({ queryKey: ['ad-campaigns'], queryFn: avinnaApi.listAdCampaigns });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: avinnaApi.listProjects });
  const charactersQuery = useQuery({ queryKey: ['characters'], queryFn: avinnaApi.listCharacters });
  const outfitsQuery = useQuery({ queryKey: ['outfits'], queryFn: avinnaApi.listOutfits });
  const locationsQuery = useQuery({ queryKey: ['locations'], queryFn: avinnaApi.listLocations });
  const generationsQuery = useQuery({ queryKey: ['generations', {}], queryFn: () => avinnaApi.listGenerations() });

  const saveProductMutation = useMutation({
    mutationFn: async () => {
      if (editingProd) {
        return avinnaApi.updateAdProduct(editingProd.id, {
          name: prodName.trim(),
          category: prodCategory.trim(),
          description: prodDesc.trim(),
          brandNotes: prodBrandNotes.trim(),
          targetAudience: prodAudience.trim(),
        });
      }
      return avinnaApi.createAdProduct({
        name: prodName.trim(),
        category: prodCategory.trim(),
        description: prodDesc.trim(),
        brandNotes: prodBrandNotes.trim(),
        targetAudience: prodAudience.trim(),
      });
    },
    onSuccess: async () => {
      setEditingProd(null);
      setProdName('');
      setProdDesc('');
      setProdBrandNotes('');
      setProdAudience('');
      await queryClient.invalidateQueries({ queryKey: ['ad-products'] });
      setBanner({ tone: 'success', title: 'Product Saved', message: 'Product record persisted.' });
    },
    onError: (err) => setBanner({ tone: 'error', title: 'Product Error', message: err instanceof Error ? err.message : 'Failed.' }),
  });

  const uploadProductImgMutation = useMutation({
    mutationFn: ({ id, imageDataUrl }: { id: string; imageDataUrl: string }) =>
      avinnaApi.uploadAdProductImage(id, { imageDataUrl, caption: 'Product Angle' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ad-products'] }),
    onError: (err) => setBanner({ tone: 'error', title: 'Upload Error', message: err instanceof Error ? err.message : 'Failed.' }),
  });

  const deleteProductMutation = useMutation({
    mutationFn: avinnaApi.deleteAdProduct,
    onSuccess: async () => {
      setPendingDeleteProd(null);
      await queryClient.invalidateQueries({ queryKey: ['ad-products'] });
    },
  });

  const createCampaignMutation = useMutation({
    mutationFn: () =>
      avinnaApi.createAdCampaign({
        projectId: campProjectId || null,
        productId: campProductId || null,
        characterId: campCharacterId || null,
        outfitId: campOutfitId || null,
        locationId: campLocationId || null,
        name: campName.trim(),
        objective: campObjective.trim(),
        format: campFormat,
        status: 'draft',
        brief: campBrief.trim(),
        script: campScript.trim(),
        callToAction: campCta.trim(),
        scenes: [],
        assetIds: [],
      }),
    onSuccess: async (res) => {
      setSelectedCampaign(res.campaign);
      setCampName('');
      setCampObjective('');
      setCampBrief('');
      setCampScript('');
      setCampCta('');
      await queryClient.invalidateQueries({ queryKey: ['ad-campaigns'] });
    },
    onError: (err) => setBanner({ tone: 'error', title: 'Campaign Error', message: err instanceof Error ? err.message : 'Failed.' }),
  });

  const updateCampaignMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<AdCampaignRecord> }) =>
      avinnaApi.updateAdCampaign(id, patch),
    onSuccess: async (res) => {
      setSelectedCampaign(res.campaign);
      await queryClient.invalidateQueries({ queryKey: ['ad-campaigns'] });
    },
  });

  const deleteCampaignMutation = useMutation({
    mutationFn: avinnaApi.deleteAdCampaign,
    onSuccess: async (_res, id) => {
      setPendingDeleteCamp(null);
      if (selectedCampaign?.id === id) setSelectedCampaign(null);
      await queryClient.invalidateQueries({ queryKey: ['ad-campaigns'] });
    },
  });

  const draftWithGeminiMutation = useMutation({
    mutationFn: () =>
      avinnaApi.generateCreativeBrief({
        mode: 'ad_campaign',
        brief: `${campName || 'Campaign'}: ${campObjective || campBrief}`,
        format: campFormat,
      }),
    onSuccess: (res) => {
      setCampBrief(res.summary);
      setCampScript(res.sections.map((s) => `${s.heading}\n${s.content}`).join('\n\n'));
      setBanner(null);
    },
    onError: (err) => setBanner({ tone: 'error', title: 'Gemini Brief Error', message: err instanceof Error ? err.message : 'Unavailable.' }),
  });

  const handleProductImagePick = async (prodId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const imageDataUrl = await readFileAsDataUrl(file);
      uploadProductImgMutation.mutate({ id: prodId, imageDataUrl });
    } catch (err) {
      setBanner({ tone: 'error', title: 'Invalid Image', message: err instanceof Error ? err.message : 'Invalid file.' });
    }
  };

  const handleExportCampaign = async (id: string, name: string) => {
    const manifest = await avinnaApi.exportAdCampaign(id);
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-campaign-brief.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const addScene = () => {
    if (!selectedCampaign || !sceneTitle.trim()) return;
    const next: AdScenePlan = {
      id: crypto.randomUUID(),
      orderIndex: selectedCampaign.scenes.length,
      title: sceneTitle.trim(),
      visualPrompt: sceneVisualPrompt.trim(),
      placementNotes: scenePlacement.trim(),
      copyLine: sceneCopy.trim(),
      durationSeconds: 5,
    };
    updateCampaignMutation.mutate({
      id: selectedCampaign.id,
      patch: { scenes: [...selectedCampaign.scenes, next] },
    });
    setSceneTitle('');
    setSceneVisualPrompt('');
    setScenePlacement('');
    setSceneCopy('');
  };

  const toggleAssetAttachment = (assetId: string) => {
    if (!selectedCampaign) return;
    const exists = selectedCampaign.assetIds.includes(assetId);
    const nextIds = exists
      ? selectedCampaign.assetIds.filter((id) => id !== assetId)
      : [...selectedCampaign.assetIds, assetId];
    updateCampaignMutation.mutate({ id: selectedCampaign.id, patch: { assetIds: nextIds } });
  };

  const products = productsQuery.data?.products ?? [];
  const campaigns = campaignsQuery.data?.campaigns ?? [];

  return (
    <div className="space-y-6">
      <Surface className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#A78BFA]">Advertising Studio</div>
          <h2 className="font-display text-xl font-semibold text-white">
            Product Catalog & Commercial Campaign Management
          </h2>
          <p className="text-sm text-[#9E9EB2] max-w-2xl">
            Manage product references, character spokespersons, wardrobe, locations, scripts, scene
            placements, and exportable production briefs.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant={tab === 'campaigns' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('campaigns')}>
            <Megaphone className="w-4 h-4" />
            Campaigns ({campaigns.length})
          </Button>
          <Button variant={tab === 'products' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('products')}>
            <Package className="w-4 h-4" />
            Products ({products.length})
          </Button>
        </div>
      </Surface>

      {banner ? <InlineBanner tone={banner.tone} title={banner.title} message={banner.message} /> : null}

      {tab === 'products' ? (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <Surface className="lg:col-span-4 p-5 space-y-3.5">
            <h3 className="font-display text-base font-semibold text-white">
              {editingProd ? 'Edit Product' : 'Register Product'}
            </h3>
            <Input placeholder="Product Name" value={prodName} onChange={(e) => setProdName(e.target.value)} />
            <Input placeholder="Category" value={prodCategory} onChange={(e) => setProdCategory(e.target.value)} />
            <Textarea rows={2} placeholder="Product description..." value={prodDesc} onChange={(e) => setProdDesc(e.target.value)} />
            <Textarea rows={2} placeholder="Brand notes & visual guidelines..." value={prodBrandNotes} onChange={(e) => setProdBrandNotes(e.target.value)} />
            <Input placeholder="Target Audience" value={prodAudience} onChange={(e) => setProdAudience(e.target.value)} />
            <div className="flex gap-2">
              <Button
                variant="primary"
                className="flex-1"
                disabled={!prodName.trim() || saveProductMutation.isPending}
                onClick={() => saveProductMutation.mutate()}
              >
                {editingProd ? 'Update Product' : 'Save Product'}
              </Button>
              {editingProd ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEditingProd(null);
                    setProdName('');
                    setProdDesc('');
                    setProdBrandNotes('');
                    setProdAudience('');
                  }}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          </Surface>

          <div className="lg:col-span-8 space-y-4">
            {productsQuery.isLoading ? (
              <Skeleton className="h-44" />
            ) : products.length === 0 ? (
              <EmptyState
                icon={<Package className="w-5 h-5" />}
                title="No products registered"
                description="Add physical or digital products with reference photos to reuse across campaigns."
              />
            ) : (
              <div className="grid sm:grid-cols-2 gap-4">
                {products.map((prod) => (
                  <Surface key={prod.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-display text-base font-semibold text-white">{prod.name}</h4>
                        <div className="text-xs text-[#84849A]">
                          {prod.category} · {prod.referenceImages.length} images
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditingProd(prod);
                            setProdName(prod.name);
                            setProdCategory(prod.category);
                            setProdDesc(prod.description);
                            setProdBrandNotes(prod.brandNotes);
                            setProdAudience(prod.targetAudience);
                          }}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setPendingDeleteProd(prod)}>
                          <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                        </Button>
                      </div>
                    </div>
                    <p className="text-xs text-[#B4B4C6] line-clamp-2">{prod.description || 'No description.'}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                      {prod.referenceImages.map((img) => (
                        <img
                          key={img.id}
                          src={img.publicUrl}
                          alt={img.caption}
                          className="w-11 h-11 rounded object-cover border border-white/10"
                        />
                      ))}
                      <label className="h-11 px-3 rounded-lg border border-dashed border-white/15 hover:border-[#A78BFA]/50 flex items-center gap-1.5 text-xs text-[#A2A2B6] cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-[#A78BFA]" />
                        <span>Add Image</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleProductImagePick(prod.id, e)}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </Surface>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <Surface className="lg:col-span-5 p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-white">New Ad Campaign</h3>
              <Button
                variant="ghost"
                size="sm"
                disabled={(!campName && !campObjective && !campBrief) || draftWithGeminiMutation.isPending}
                onClick={() => draftWithGeminiMutation.mutate()}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#C4B5FD]" />
                {draftWithGeminiMutation.isPending ? 'Drafting...' : 'Draft Brief'}
              </Button>
            </div>
            <Input placeholder="Campaign Name" value={campName} onChange={(e) => setCampName(e.target.value)} />
            <Input placeholder="Primary Objective" value={campObjective} onChange={(e) => setCampObjective(e.target.value)} />
            <div className="grid grid-cols-2 gap-2.5">
              <Select value={campFormat} onChange={(e) => setCampFormat(e.target.value as typeof campFormat)}>
                <option value="multi">Multi-Format</option>
                <option value="image">Image Campaign</option>
                <option value="video">Video Spot</option>
              </Select>
              <Select value={campProjectId} onChange={(e) => setCampProjectId(e.target.value)}>
                <option value="">Workspace Project</option>
                {(projectsQuery.data?.projects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
              <Select value={campProductId} onChange={(e) => setCampProductId(e.target.value)}>
                <option value="">Featured Product</option>
                {products.map((pr) => (
                  <option key={pr.id} value={pr.id}>{pr.name}</option>
                ))}
              </Select>
              <Select value={campCharacterId} onChange={(e) => setCampCharacterId(e.target.value)}>
                <option value="">Character / Talent</option>
                {(charactersQuery.data?.characters ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
              <Select value={campOutfitId} onChange={(e) => setCampOutfitId(e.target.value)}>
                <option value="">Wardrobe Outfit</option>
                {(outfitsQuery.data?.outfits ?? []).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </Select>
              <Select value={campLocationId} onChange={(e) => setCampLocationId(e.target.value)}>
                <option value="">Location Set</option>
                {(locationsQuery.data?.locations ?? []).map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </Select>
            </div>
            <Textarea rows={2} placeholder="Campaign creative brief..." value={campBrief} onChange={(e) => setCampBrief(e.target.value)} />
            <Textarea rows={3} placeholder="Ad copy / script..." value={campScript} onChange={(e) => setCampScript(e.target.value)} />
            <Input placeholder="Call To Action (CTA)" value={campCta} onChange={(e) => setCampCta(e.target.value)} />
            <Button
              variant="primary"
              className="w-full"
              disabled={!campName.trim() || createCampaignMutation.isPending}
              onClick={() => createCampaignMutation.mutate()}
            >
              <Plus className="w-4 h-4" />
              Create Campaign
            </Button>

            <div className="space-y-2 pt-3 border-t border-white/[0.08]">
              {campaigns.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setSelectedCampaign(c)}
                  className={`p-3 rounded-lg border cursor-pointer flex items-center justify-between gap-2 ${
                    selectedCampaign?.id === c.id
                      ? 'border-[#A78BFA] bg-[#8B5CF6]/10'
                      : 'border-white/10 bg-[#101016] hover:border-white/25'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{c.name}</div>
                    <div className="text-xs text-[#84849A]">
                      {c.format} · {c.status} · {c.scenes.length} scenes · {formatShortDate(c.updatedAt)}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingDeleteCamp(c);
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                  </Button>
                </div>
              ))}
            </div>
          </Surface>

          <Surface className="lg:col-span-7 p-5 space-y-5">
            {selectedCampaign ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/[0.08]">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">{selectedCampaign.name}</h3>
                    <div className="text-xs text-[#9E9EB2]">
                      {selectedCampaign.objective || 'Commercial campaign'} · CTA: {selectedCampaign.callToAction || 'None'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      value={selectedCampaign.status}
                      onChange={(e) =>
                        updateCampaignMutation.mutate({
                          id: selectedCampaign.id,
                          patch: { status: e.target.value as AdCampaignRecord['status'] },
                        })
                      }
                      className="h-9 w-36 text-xs"
                    >
                      <option value="draft">Draft</option>
                      <option value="in_production">In Production</option>
                      <option value="ready">Ready</option>
                      <option value="archived">Archived</option>
                    </Select>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleExportCampaign(selectedCampaign.id, selectedCampaign.name)}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Brief
                    </Button>
                  </div>
                </div>

                {selectedCampaign.brief ? (
                  <div className="text-xs text-[#C4C4D4] bg-[#101016] border border-white/[0.06] rounded-lg p-3 leading-relaxed">
                    {selectedCampaign.brief}
                  </div>
                ) : null}

                {/* Scene Planner */}
                <div className="space-y-3">
                  <div className="text-xs font-medium text-[#C4B5FD]">
                    Scene & Product Placement Plan ({selectedCampaign.scenes.length})
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5 bg-[#101016] p-3 rounded-lg border border-white/[0.08]">
                    <Input placeholder="Scene Title" value={sceneTitle} onChange={(e) => setSceneTitle(e.target.value)} />
                    <Input placeholder="Product placement notes" value={scenePlacement} onChange={(e) => setScenePlacement(e.target.value)} />
                    <Input placeholder="Visual prompt" value={sceneVisualPrompt} onChange={(e) => setSceneVisualPrompt(e.target.value)} />
                    <div className="flex gap-2">
                      <Input placeholder="Voiceover / Copy line" value={sceneCopy} onChange={(e) => setSceneCopy(e.target.value)} />
                      <Button variant="primary" size="sm" disabled={!sceneTitle.trim()} onClick={addScene}>
                        <Plus className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  {selectedCampaign.scenes.map((sc, idx) => (
                    <div key={sc.id} className="p-3 rounded-lg bg-[#101016] border border-white/10 flex items-start justify-between gap-3">
                      <div className="space-y-1 text-xs">
                        <div className="font-medium text-white">#{idx + 1} · {sc.title}</div>
                        {sc.visualPrompt ? <div className="text-[#9E9EB2]">Visual: {sc.visualPrompt}</div> : null}
                        {sc.placementNotes ? <div className="text-[#C4B5FD]">Placement: {sc.placementNotes}</div> : null}
                        {sc.copyLine ? <div className="text-[#B4B4C6]">Copy: “{sc.copyLine}”</div> : null}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          updateCampaignMutation.mutate({
                            id: selectedCampaign.id,
                            patch: { scenes: selectedCampaign.scenes.filter((x) => x.id !== sc.id) },
                          })
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                      </Button>
                    </div>
                  ))}
                </div>

                {/* Attach Generation Library Assets */}
                <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                  <div className="text-xs font-medium text-[#C4B5FD]">
                    Attached Studio Assets ({selectedCampaign.assetIds.length})
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 max-h-40 overflow-y-auto">
                    {(generationsQuery.data?.generations ?? [])
                      .filter((g) => g.assets[0])
                      .slice(0, 18)
                      .map((g) => {
                        const attached = selectedCampaign.assetIds.includes(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => toggleAssetAttachment(g.id)}
                            className={`rounded-lg overflow-hidden border aspect-square cursor-pointer ${
                              attached ? 'border-[#A78BFA] ring-2 ring-[#A78BFA]/40' : 'border-white/10 opacity-65 hover:opacity-100'
                            }`}
                            title={g.prompt}
                          >
                            <img src={g.assets[0].publicUrl} alt={g.prompt} className="w-full h-full object-cover" />
                          </button>
                        );
                      })}
                  </div>
                </div>
              </>
            ) : (
              <EmptyState
                icon={<Megaphone className="w-5 h-5" />}
                title="Select or create a Campaign"
                description="Plan ad scenes, attach products & characters, manage scripts, and export complete commercial manifests."
              />
            )}
          </Surface>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteProd !== null}
        title="Delete Product"
        description={`Delete "${pendingDeleteProd?.name}" and its product reference images?`}
        confirmLabel="Delete Product"
        isPending={deleteProductMutation.isPending}
        onCancel={() => setPendingDeleteProd(null)}
        onConfirm={() => pendingDeleteProd && deleteProductMutation.mutate(pendingDeleteProd.id)}
      />

      <ConfirmDialog
        open={pendingDeleteCamp !== null}
        title="Delete Campaign"
        description={`Delete campaign "${pendingDeleteCamp?.name}"?`}
        confirmLabel="Delete Campaign"
        isPending={deleteCampaignMutation.isPending}
        onCancel={() => setPendingDeleteCamp(null)}
        onConfirm={() => pendingDeleteCamp && deleteCampaignMutation.mutate(pendingDeleteCamp.id)}
      />
    </div>
  );
}
