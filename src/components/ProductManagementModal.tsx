import React, { useMemo, useRef, useState } from 'react';
import { EGG_SIZES, EggSize, Member, MembershipPayment, Product, OfficerRole, User as SystemUser } from '../types';
import { resolveOfficerPrefixed } from '../utils/officers';
import { getDerivedMemberStatus } from '../utils/membership';
import {
  EGG_SIZE_SHORT_LABELS,
  formatEggPriceDisplay,
  isEggCatalogProduct,
  sanitizeEggSizePrices
} from '../utils/eggInventory';
import { compressImageFile, hasAttachedImage } from '../utils/imageUpload';
import ArchiveRecordModal from './ArchiveRecordModal';
import PermanentDeleteModal from './PermanentDeleteModal';
import { ShoppingBag, Plus, Edit, Trash2, Eye, EyeOff, X, Search, Tag, Package, User, Phone, MapPin, Upload, Image as ImageIcon, AlertCircle, Archive, ArchiveRestore } from 'lucide-react';

const AFA_IGP_SELLER_VALUE = '__afa_igp__';
const LEGACY_SELLER_VALUE = '__legacy__';
const AFA_IGP_SELLER_NAME = 'Alegria Farmers Association (AFA IGP)';
const AFA_IGP_SELLER_SITIO = 'Barangay Alegria';

interface ProductManagementModalProps {
  products: Product[];
  currentRole: OfficerRole;
  onAddProduct: (product: Omit<Product, 'id'>) => void;
  onUpdateProduct: (product: Product) => void;
  onToggleArchiveProduct?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteProduct?: (id: string, reason?: string) => void;
  onClose: () => void;
  users?: SystemUser[];
  members?: Member[];
  membershipPayments?: MembershipPayment[];
  membershipYear?: number;
}


export default function ProductManagementModal({
  products,
  currentRole,
  onAddProduct,
  onUpdateProduct,
  onToggleArchiveProduct,
  onDeleteProduct,
  onClose,
  users = [],
  members = [],
  membershipPayments = [],
  membershipYear
}: ProductManagementModalProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [archiveFilter, setArchiveFilter] = useState<'active' | 'archived'>('active');
  const [archiveTarget, setArchiveTarget] = useState<Product | null>(null);
  const [permDeleteTarget, setPermDeleteTarget] = useState<Product | null>(null);
  const [showAddEditModal, setShowAddEditModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Product['category']>('Produce');
  const [price, setPrice] = useState<number>(100);
  const [eggSizePricesInput, setEggSizePricesInput] = useState<Record<EggSize, string>>({
    'Small': '',
    'Medium': '',
    'Large': '',
    'Extra Large (XL)': '',
    'Jumbo': '',
    'Cracked / Slightly Broken': ''
  });
  const [unit, setUnit] = useState('per kilo');
  const [quantityAvailable, setQuantityAvailable] = useState('100 kilos');
  const [description, setDescription] = useState('');
  const [specs, setSpecs] = useState('');
  const [stockStatus, setStockStatus] = useState<Product['stockStatus']>('In Stock');
  const [selectedSellerKey, setSelectedSellerKey] = useState<string>('');
  const [sellerMemberId, setSellerMemberId] = useState<string | undefined>(undefined);
  const [farmerName, setFarmerName] = useState('');
  const [farmerSitio, setFarmerSitio] = useState('');
  const [farmerPhone, setFarmerPhone] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState('');
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [isPublished, setIsPublished] = useState(true);
  const [otherCategory, setOtherCategory] = useState('');
  const hasEggCatalogProduct = products.some(isEggCatalogProduct);
  const canManageProducts = ['President', 'Treasurer', 'Assistant_Treasurer', 'Auditor', 'PIO'].includes(currentRole);
  const resolvedMembershipYear = membershipYear ?? new Date().getFullYear();

  const officerRoleByMemberId = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) {
      if (!u || u.isArchived || u.role === 'Member' || u.isApproved === false) continue;
      const roleLabel = String(u.role).replace(/_/g, ' ');
      if (u.memberId) map.set(u.memberId, roleLabel);
      if (u.id) map.set(u.id, roleLabel);
    }
    return map;
  }, [users]);

  const activeSellerMembers = useMemo(() => {
    return members
      .filter((m) => {
        if (!m || m.isArchived || !m.id || !m.name) return false;
        if (m.registrationStatus && m.registrationStatus !== 'Approved') return false;
        const isActiveOfficer = officerRoleByMemberId.has(m.id) && m.status !== 'Inactive';
        const isActiveMember =
          getDerivedMemberStatus(m, membershipPayments, resolvedMembershipYear) === 'Active' ||
          (membershipPayments.length === 0 && m.status === 'Active');
        return isActiveMember || isActiveOfficer;
      })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [members, membershipPayments, resolvedMembershipYear, officerRoleByMemberId]);

  const afaOfficePhone = useMemo(() => {
    const pio = users.find((u) => !u.isArchived && u.role === 'PIO' && u.contactNumber);
    const treasurer = users.find((u) => !u.isArchived && u.role === 'Treasurer' && u.contactNumber);
    return pio?.contactNumber || treasurer?.contactNumber || 'Contact AFA Office';
  }, [users]);

  const applySellerSelection = (key: string) => {
    setSelectedSellerKey(key);
    if (!key) {
      setSellerMemberId(undefined);
      setFarmerName('');
      setFarmerSitio('');
      setFarmerPhone('');
      return;
    }
    if (key === AFA_IGP_SELLER_VALUE) {
      setSellerMemberId(undefined);
      setFarmerName(AFA_IGP_SELLER_NAME);
      setFarmerSitio(AFA_IGP_SELLER_SITIO);
      setFarmerPhone(afaOfficePhone);
      return;
    }
    const chosen = activeSellerMembers.find((m) => m.id === key) || members.find((m) => m.id === key);
    if (chosen) {
      setSellerMemberId(chosen.id);
      setFarmerName(chosen.name || '');
      setFarmerSitio(chosen.farmLocation || '');
      setFarmerPhone(chosen.contactNumber || '');
    }
  };

  // Resolved from the officers ACTUALLY delegated in the system — no hardcoded names.
  const getOfficerTitle = (role: OfficerRole) => resolveOfficerPrefixed(users, role);

  const handleProductImageFile = async (file: File) => {
    setImageError('');
    setIsProcessingImage(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 960,
        maxHeight: 720,
        quality: 0.82
      });
      setImageUrl(compressed);
    } catch (error: any) {
      setImageError(error?.message || 'Please select a valid image file (PNG, JPG, or WebP).');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleProductImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void handleProductImageFile(file);
    }
  };

  const resetEggSizePricesInput = (source?: Product['eggSizePrices']) => {
    const clean = sanitizeEggSizePrices(source);
    setEggSizePricesInput({
      'Small': clean?.['Small'] ? String(clean['Small']) : '',
      'Medium': clean?.['Medium'] ? String(clean['Medium']) : '',
      'Large': clean?.['Large'] ? String(clean['Large']) : '',
      'Extra Large (XL)': clean?.['Extra Large (XL)'] ? String(clean['Extra Large (XL)']) : '',
      'Jumbo': clean?.['Jumbo'] ? String(clean['Jumbo']) : '',
      'Cracked / Slightly Broken': clean?.['Cracked / Slightly Broken'] ? String(clean['Cracked / Slightly Broken']) : ''
    });
  };

  const handleOpenAdd = () => {
    if (!canManageProducts) return;
    setEditingProduct(null);
    setName('');
    setCategory('Produce');
    setPrice(100);
    resetEggSizePricesInput();
    setUnit('per kilo');
    setQuantityAvailable('100 kilos');
    setDescription('');
    setSpecs('');
    setStockStatus('In Stock');
    setSelectedSellerKey('');
    setSellerMemberId(undefined);
    setFarmerName('');
    setFarmerSitio('');
    setFarmerPhone('');
    setImageUrl('');
    setImageError('');
    setIsPublished(true);
    setOtherCategory('');
    setShowAddEditModal(true);
  };

  const handleOpenEggSetup = () => {
    setEditingProduct(null);
    setName('Chicken Eggs');
    setCategory('Produce');
    setPrice(0);
    resetEggSizePricesInput();
    setUnit('per egg');
    setQuantityAvailable('Managed automatically from verified harvests');
    setDescription('Fresh eggs from the AFA poultry project. Contact AFA to place an order.');
    setSpecs('');
    setStockStatus('In Stock');
    setSelectedSellerKey(AFA_IGP_SELLER_VALUE);
    setSellerMemberId(undefined);
    setFarmerName(AFA_IGP_SELLER_NAME);
    setFarmerSitio(AFA_IGP_SELLER_SITIO);
    setFarmerPhone(afaOfficePhone);
    setImageUrl('');
    setImageError('');
    setIsPublished(true);
    setOtherCategory('');
    setShowAddEditModal(true);
  };

  const STANDARD_PRODUCT_CATEGORIES = [
    'Produce',
    'Livestock',
    'Processed Goods',
    'Seeds & Fertilizer',
    'Coffee & Crops',
    'Rental Assets'
  ];

  const handleOpenEdit = (p: Product) => {
    setEditingProduct(p);
    setName(p.name);
    if (STANDARD_PRODUCT_CATEGORIES.includes(p.category)) {
      setCategory(p.category);
      setOtherCategory('');
    } else {
      setCategory('Other');
      setOtherCategory(p.category === 'Other' ? '' : p.category);
    }
    setPrice(p.price);
    resetEggSizePricesInput(p.eggSizePrices);
    setUnit(p.unit);
    setQuantityAvailable(p.quantityAvailable || 'Available in harvest stock');
    setDescription(p.description);
    setSpecs(p.specs || '');
    setStockStatus(p.stockStatus);
    const existingName = (p.farmerName || p.contactPerson || '').trim();
    const matchedActiveMember =
      (p.sellerMemberId ? activeSellerMembers.find((m) => m.id === p.sellerMemberId) : undefined) ||
      (existingName ? activeSellerMembers.find((m) => m.name.trim().toLowerCase() === existingName.toLowerCase()) : undefined);
    if (matchedActiveMember) {
      setSelectedSellerKey(matchedActiveMember.id);
      setSellerMemberId(matchedActiveMember.id);
      setFarmerName(matchedActiveMember.name || '');
      setFarmerSitio(matchedActiveMember.farmLocation || '');
      setFarmerPhone(matchedActiveMember.contactNumber || '');
    } else if (/^alegria farmers association|^afa\b/i.test(existingName)) {
      setSelectedSellerKey(AFA_IGP_SELLER_VALUE);
      setSellerMemberId(undefined);
      setFarmerName(AFA_IGP_SELLER_NAME);
      setFarmerSitio(p.farmerSitio || AFA_IGP_SELLER_SITIO);
      setFarmerPhone(p.farmerPhone || afaOfficePhone);
    } else if (existingName) {
      setSelectedSellerKey(LEGACY_SELLER_VALUE);
      setSellerMemberId(p.sellerMemberId);
      setFarmerName(existingName);
      setFarmerSitio(p.farmerSitio || '');
      setFarmerPhone(p.farmerPhone || '');
    } else {
      setSelectedSellerKey('');
      setSellerMemberId(undefined);
      setFarmerName('');
      setFarmerSitio('');
      setFarmerPhone('');
    }
    setImageUrl(p.imageUrl || '');
    setImageError('');
    setIsPublished(p.isPublished);
    setShowAddEditModal(true);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !description.trim() || !selectedSellerKey || !farmerName.trim()) return;
    if (!hasAttachedImage(imageUrl)) {
      setImageError('A product picture is required. Please upload or attach an image before saving.');
      return;
    }

    const finalCategory = category === 'Other' ? otherCategory.trim() : category.trim();
    if (!finalCategory) return;

    const isEggItem = isEggCatalogProduct({ name });
    const cleanEggSizePrices = isEggItem ? sanitizeEggSizePrices(eggSizePricesInput) : undefined;
    const configuredSizePrices = cleanEggSizePrices
      ? EGG_SIZES.map((s) => cleanEggSizePrices[s]).filter((v): v is number => typeof v === 'number' && v > 0)
      : [];
    const resolvedBasePrice = Number(price) > 0
      ? Number(price)
      : configuredSizePrices.length > 0
        ? Math.min(...configuredSizePrices)
        : 0;

    if (isEggItem && resolvedBasePrice <= 0 && configuredSizePrices.length === 0) {
      return;
    }

    const contactStr = `${farmerName || 'AFA Member Farmer'} ${farmerSitio ? `• ${farmerSitio}` : ''} (${farmerPhone || 'Contact AFA Officer'})`;

    if (editingProduct) {
      onUpdateProduct({
        ...editingProduct,
        name,
        cebName: '',
        category: finalCategory,
        price: resolvedBasePrice,
        eggSizePrices: cleanEggSizePrices,
        unit,
        quantityAvailable,
        description,
        specs,
        stockStatus,
        sellerMemberId,
        farmerName,
        farmerSitio,
        farmerPhone,
        contactPerson: contactStr,
        imageUrl,
        isPublished,
        updatedBy: getOfficerTitle(currentRole),
        dateUpdated: new Date().toISOString().split('T')[0]
      });
    } else {
      onAddProduct({
        name,
        cebName: '',
        category: finalCategory,
        price: resolvedBasePrice,
        eggSizePrices: cleanEggSizePrices,
        unit,
        quantityAvailable,
        description,
        specs,
        stockStatus,
        sellerMemberId,
        farmerName,
        farmerSitio,
        farmerPhone,
        contactPerson: contactStr,
        imageUrl,
        isPublished,
        updatedBy: getOfficerTitle(currentRole),
        managedBy: getOfficerTitle(currentRole),
        dateUpdated: new Date().toISOString().split('T')[0]
      });
    }

    setShowAddEditModal(false);
  };

  const handleTogglePublish = (p: Product) => {
    onUpdateProduct({
      ...p,
      isPublished: !p.isPublished,
      updatedBy: getOfficerTitle(currentRole),
      dateUpdated: new Date().toISOString().split('T')[0]
    });
  };

  const activeProductsList = products.filter(p => !p.isArchived);
  const archivedProductsList = products.filter(p => Boolean(p.isArchived));
  const scopedProducts = archiveFilter === 'active' ? activeProductsList : archivedProductsList;

  const filteredProducts = scopedProducts.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory =
      selectedCategory === 'All' ||
      (selectedCategory === 'Other'
        ? (p.category === 'Other' || !STANDARD_PRODUCT_CATEGORIES.includes(p.category))
        : p.category === selectedCategory);
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="w-full text-left">
      <div className="dim-card w-full rounded-3xl overflow-hidden flex flex-col text-[#163327]">

        {/* HEADER */}
        <div className="p-4 sm:p-5 bg-gradient-to-b from-[#FAF8F5] to-[#F3F8F4] border-b border-[#E3EFE6] flex justify-between items-center gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-2xl bg-[#FFF0C2] border border-[#E9B34A]/50 text-[#8A5404] shrink-0">
              <ShoppingBag className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#1B4332] truncate">
                Product Catalog
              </h2>
              <p className="text-xs text-[#455C50] font-medium truncate">
                FAMS • Alegria Farmers Association
              </p>
            </div>
          </div>
          <span className="text-xs font-extrabold font-mono bg-[#1B4332] text-[#FFF0C2] px-3 py-1 rounded-full shrink-0">
            {filteredProducts.length} items
          </span>
        </div>

        {/* CONTROLS BAR */}
        <div className="p-3.5 sm:p-4 bg-[#FAF8F5] border-b border-[#E3EFE6] flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto flex-1 max-w-lg">
            <div className="relative w-full">
              <Search className="w-4 h-4 text-[#455C50] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search products..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="form-input pl-10 pr-3 py-2 text-sm text-[#163327]"
              />
            </div>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="form-control sm:w-auto px-3 py-2 text-sm text-[#163327] shrink-0"
            >
              <option value="All">All Categories</option>
              <option value="Produce">Produce</option>
              <option value="Livestock">Livestock</option>
              <option value="Processed Goods">Processed Goods</option>
              <option value="Seeds & Fertilizer">Seeds &amp; Fertilizer</option>
              <option value="Coffee & Crops">Coffee &amp; Crops</option>
              <option value="Rental Assets">Rental Assets</option>
              <option value="Other">Other</option>
            </select>
          </div>

          {canManageProducts ? (
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              {!hasEggCatalogProduct && (
                <button
                  type="button"
                  onClick={handleOpenEggSetup}
                  className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-md shrink-0"
                >
                  <Tag className="w-4 h-4" />
                  <span>Set Egg Price</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenAdd}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-md shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Add Product</span>
              </button>
            </div>
          ) : null}
        </div>

        <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setArchiveFilter('active')}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${archiveFilter === 'active' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
            >
              Active ({activeProductsList.length})
            </button>
            <button
              type="button"
              onClick={() => setArchiveFilter('archived')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${archiveFilter === 'archived' ? 'bg-amber-700 text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Archived ({archivedProductsList.length})</span>
            </button>
          </div>
          <p className="text-xs font-semibold text-[#4A5F57]">
            Egg listing stock and availability update automatically from verified harvests and egg sales.
          </p>
        </div>

        {/* PRODUCTS GRID / LIST */}
        <div className="p-6 space-y-4">
          {filteredProducts.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-2xl border border-[#D5CFC1]">
              <Package className="w-12 h-12 text-[#4A5F57] mx-auto mb-3" />
              <p className="text-sm font-bold text-[#1B4332]">No products found</p>
              <p className="text-xs text-[#4A5F57] mt-1">Use &ldquo;Add Product&rdquo; to register a new item in the catalog.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredProducts.map((product) => (
                <div
                  key={product.id}
                  className={`p-4 rounded-2xl border transition-all flex flex-col justify-between space-y-3 ${
                    product.isPublished
                      ? 'bg-white border-[#D5CFC1] hover:border-[#C9BDAE]'
                      : 'bg-[#F7F4EF] border-[#D5CFC1] opacity-80'
                  }`}
                >
                  <div>
                    {product.imageUrl && (
                      <div className="product-media-frame mb-3 max-h-44">
                        <img src={product.imageUrl} alt={product.name} loading="lazy" />
                      </div>
                    )}
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                          {product.category}
                        </span>
                        <h3 className="text-sm font-black text-[#1B4332] mt-1">{product.name}</h3>
                      </div>

                      {canManageProducts && (
                      <div className="flex items-center gap-1">
                        {!product.isArchived ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleTogglePublish(product)}
                              title={product.isPublished ? 'Unpublish from Public Catalog' : 'Publish to Public Catalog'}
                              className={`p-1.5 rounded-lg border text-xs transition-all cursor-pointer ${
                                product.isPublished
                                  ? 'bg-emerald-100 text-emerald-700 border-emerald-200 hover:bg-emerald-200'
                                  : 'bg-slate-200 text-[#4A5F57] border-slate-300 hover:text-[#1B4332]'
                              }`}
                            >
                              {product.isPublished ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenEdit(product)}
                              className="p-1.5 rounded-lg bg-[#F7F4EF] text-[#1B4332] border border-[#D5CFC1] hover:bg-[#F0EDE7] transition-all cursor-pointer"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>

                            {onToggleArchiveProduct && (
                              <button
                                type="button"
                                onClick={() => setArchiveTarget(product)}
                                title="Archive Product"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 text-[11px] font-bold transition-all cursor-pointer"
                              >
                                <Archive className="w-3.5 h-3.5" />
                                <span>Archive</span>
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            {onToggleArchiveProduct && (
                              <button
                                type="button"
                                onClick={() => onToggleArchiveProduct(product.id, false)}
                                title="Restore Product"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 text-[11px] font-bold transition-all cursor-pointer"
                              >
                                <ArchiveRestore className="w-3.5 h-3.5" />
                                <span>Restore</span>
                              </button>
                            )}
                            {currentRole === 'President' && onDeleteProduct && (
                              <button
                                type="button"
                                onClick={() => setPermDeleteTarget(product)}
                                title="Delete Permanently (President Only)"
                                className="p-1.5 rounded-lg bg-rose-100 text-rose-700 border border-rose-200 hover:bg-rose-200 transition-all cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                      )}
                    </div>

                    <p className="text-xs text-[#4A5F57] mt-2 line-clamp-2">{product.description}</p>

                    {product.specs && (
                      <p className="text-[11px] text-[#4A5F57] italic mt-1">Specs: {product.specs}</p>
                    )}

                    {isEggCatalogProduct(product) && product.eggSizePrices && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {EGG_SIZES.map((size) => {
                          const sizePrice = product.eggSizePrices?.[size];
                          if (!sizePrice || sizePrice <= 0) return null;
                          const isCracked = size === 'Cracked / Slightly Broken';
                          return (
                            <span
                              key={size}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-black border ${
                                isCracked
                                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                                  : 'bg-[#EAF4EC] text-[#1B4332] border-[#1B4332]/20'
                              }`}
                            >
                              <span>{EGG_SIZE_SHORT_LABELS[size]}:</span>
                              <span className="font-mono text-[#C2410C]">₱{sizePrice.toLocaleString()}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {/* Quantity Available & Farmer Details */}
                    <div className="mt-2.5 p-2.5 bg-[#F7F4EF] border border-[#D5CFC1] rounded-xl space-y-1 text-xs">
                      {product.quantityAvailable && (
                        <div className="flex items-center gap-1.5 text-[#1B4332] font-semibold">
                          <Package className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span><strong>Quantity:</strong> {product.quantityAvailable}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 text-[#1B4332] font-semibold">
                        <User className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span><strong>Selling Farmer:</strong> {product.farmerName || product.contactPerson || 'AFA Member'}</span>
                      </div>
                      {(product.farmerSitio || product.farmerPhone) && (
                        <div className="flex items-center gap-3 text-[11px] text-[#4A5F57] pl-5">
                          {product.farmerSitio && (
                            <span className="flex items-center gap-1"><MapPin className="w-3 h-3 text-[#4A5F57]" /> {product.farmerSitio}</span>
                          )}
                          {product.farmerPhone && (
                            <span className="flex items-center gap-1"><Phone className="w-3 h-3 text-emerald-700" /> {product.farmerPhone}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#D5CFC1] flex items-center justify-between text-xs">
                    <div>
                      <span className="text-sm font-mono font-black text-amber-700">
                        {isEggCatalogProduct(product)
                          ? formatEggPriceDisplay(product, 'PHP ')
                          : `PHP ${product.price.toLocaleString()}`}
                      </span>
                      <span className="text-[10px] text-[#4A5F57] ml-1">/ {product.unit}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        product.stockStatus === 'In Stock' ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' :
                        product.stockStatus === 'Low Stock' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                        product.stockStatus === 'Pre-Order' ? 'bg-blue-100 text-blue-700 border border-blue-200' :
                        'bg-rose-100 text-rose-700 border border-rose-200'
                      }`}>
                        {product.stockStatus}
                      </span>

                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        product.isPublished ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' : 'bg-slate-200 text-[#4A5F57] border border-slate-300'
                      }`}>
                        {product.isPublished ? 'Published' : 'Draft'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* PAGE FOOTER */}
        <div className="p-3.5 bg-white border-t border-[#D5CFC1] text-[10px] text-[#4A5F57] text-center font-mono">
          Alegria Farmers Association (AFA) • Product Registry        </div>
      </div>

      {/* ADD / EDIT PRODUCT SUB-MODAL (Mobile Bottom-Sheet -> Desktop Dialog) */}
      {showAddEditModal && (
        <div className="modal-backdrop z-[100] animate-fade-in text-left" onClick={() => setShowAddEditModal(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="modal-panel !max-w-3xl p-4 sm:p-6 space-y-4 text-[#163327]"
          >
            <div className="w-11 h-1 rounded-full bg-[#1B4332]/20 mx-auto sm:hidden" aria-hidden="true" />
            <div className="flex justify-between items-center border-b border-[#E3EFE6] pb-3">
              <h3 className="font-display text-base sm:text-lg font-bold text-[#1B4332] flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-[#C2410C]" />
                <span>{editingProduct ? 'Edit Product' : 'Add New Product'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddEditModal(false)}
                aria-label="Close product form"
                className="min-w-10 min-h-10 rounded-xl flex items-center justify-center text-[#455C50] hover:bg-[#EAF6EE] hover:text-[#1B4332] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-3.5 text-sm">
              {/* REQUIRED PRODUCT PICTURE UPLOAD */}
              <div className="space-y-2">
                <label className="block text-[#1B4332] font-bold">
                  Product Picture (Required){' '}
                  <span className="text-[#C2410C]" aria-hidden="true">*</span>
                </label>

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleProductImageChange}
                  className="hidden"
                  aria-label="Upload product picture"
                />

                {imageUrl ? (
                  <div className="dim-card rounded-2xl p-3 space-y-2.5">
                    <div className="product-media-frame max-h-52">
                      <img src={imageUrl} alt={name || 'Product preview'} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#2D6A4F] inline-flex items-center gap-1.5">
                        <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Picture attached</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => imageInputRef.current?.click()}
                          className="btn-bevel-secondary px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Replace Photo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setImageUrl('');
                            setImageError('');
                          }}
                          className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => imageInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        imageInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingImage(true);
                    }}
                    onDragLeave={() => setIsDraggingImage(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingImage(false);
                      const droppedFile = e.dataTransfer.files?.[0];
                      if (droppedFile) void handleProductImageFile(droppedFile);
                    }}
                    className={`rounded-2xl border-2 border-dashed p-5 text-center cursor-pointer transition-all ${
                      imageError
                        ? 'border-rose-400 bg-rose-50/60'
                        : isDraggingImage
                        ? 'border-[#1B4332] bg-[#EAF6EE]'
                        : 'border-[#B8CEBF] bg-[#FAF8F5] hover:border-[#1B4332] hover:bg-white'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-2xl bg-[#D6EFD9] text-[#1B4332] mx-auto mb-2 flex items-center justify-center">
                      <Upload className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-extrabold text-[#1B4332]">
                      {isProcessingImage
                        ? 'Processing image...'
                        : 'Click or drag & drop a product photo here'}
                    </p>
                    <p className="text-xs text-[#455C50] mt-1 font-medium">
                      Required • PNG, JPG, or WebP (automatically compressed for fast loading)
                    </p>
                  </div>
                )}

                {imageError && (
                  <p role="alert" className="flex items-center gap-1.5 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{imageError}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[#1B4332] font-bold mb-1">Product Name:</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="form-input px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <div>
                    <label className="block text-[#4A5F57] font-bold mb-1">Category:</label>
                    <select
                      value={category}
                      onChange={(e) => {
                        if (e.target.value !== 'Other') { setOtherCategory(''); }
                        setCategory(e.target.value as any);
                      }}
                      className="w-full bg-white border border-[#D5CFC1] rounded-xl px-3 py-2 text-[#1B4332] focus:outline-none focus:border-emerald-500"
                    >
                      <option value="Produce">Produce</option>
                      <option value="Livestock">Livestock</option>
                      <option value="Processed Goods">Processed Goods</option>
                      <option value="Seeds & Fertilizer">Seeds &amp; Fertilizer</option>
                      <option value="Coffee & Crops">Coffee &amp; Crops</option>
                      <option value="Rental Assets">Rental Assets</option>
                      <option value="Other">Other (Type your own)</option>
                    </select>
                  </div>
                  {category === 'Other' && (
                    <div>
                      <label className="block text-[#4A5F57] font-bold mb-1">Specify Product Category:</label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={otherCategory}
                        onChange={(e) => setOtherCategory(e.target.value)}
                        placeholder="e.g., Handicrafts, Native Delicacies, Farm Tools..."
                        className="w-full bg-white border border-[#D5CFC1] rounded-xl px-3 py-2 text-[#1B4332] focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[#4A5F57] font-bold mb-1">Stock Status:</label>
                  <select
                    value={stockStatus}
                    onChange={(e) => setStockStatus(e.target.value as any)}
                    className="w-full bg-white border border-[#D5CFC1] rounded-xl px-3 py-2 text-[#1B4332] focus:outline-none focus:border-emerald-500"
                  >
                    <option value="In Stock">In Stock</option>
                    <option value="Low Stock">Low Stock</option>
                    <option value="Pre-Order">Pre-Order</option>
                    <option value="Out of Stock">Out of Stock</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#4A5F57] font-bold mb-1">
                    {isEggCatalogProduct({ name })
                      ? 'Base / Default Price (PHP):'
                      : 'Price (PHP):'}
                  </label>
                  <input
                    type="number"
                    min={isEggCatalogProduct({ name }) && sanitizeEggSizePrices(eggSizePricesInput) ? 0 : isEggCatalogProduct({ name }) ? 0.01 : 0}
                    step="0.01"
                    required={!isEggCatalogProduct({ name }) || !sanitizeEggSizePrices(eggSizePricesInput)}
                    value={price}
                    onChange={(e) => setPrice(Number(e.target.value))}
                    className="w-full bg-white border border-[#D5CFC1] rounded-xl px-3 py-2 text-[#1B4332] focus:outline-none focus:border-emerald-500 font-mono"
                  />
                  {isEggCatalogProduct({ name }) && (
                    <p className="mt-1 text-[10px] font-semibold text-[#4A5F57]">
                      Used for unclassified eggs or any size without a specific price below.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[#4A5F57] font-bold mb-1">Unit:</label>
                  <input
                    type="text"
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full bg-white border border-[#D5CFC1] rounded-xl px-3 py-2 text-[#1B4332] focus:outline-none focus:border-emerald-500"
                  />
                  {isEggCatalogProduct({ name }) && (
                    <p className="mt-1 text-[10px] font-semibold text-[#4A5F57]">
                      Enter a unit such as &ldquo;per egg&rdquo; or &ldquo;per tray&rdquo;. Public stock is calculated in eggs.
                    </p>
                  )}
                </div>
              </div>

              {isEggCatalogProduct({ name }) && (
                <div className="p-3.5 bg-[#EAF4EC] border border-[#1B4332]/20 rounded-2xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#1B4332] flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-[#2D6A4F]" />
                      <span>
                        {`Price Segregation by Egg Size (PHP / ${unit || 'unit'})`}
                      </span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {EGG_SIZES.map((size) => {
                      const isCracked = size === 'Cracked / Slightly Broken';
                      return (
                        <div
                          key={size}
                          className={`rounded-xl p-2 border ${
                            isCracked ? 'bg-amber-50/90 border-amber-300' : 'bg-white border-[#D5CFC1]'
                          }`}
                        >
                          <label
                            className={`block text-[11px] font-extrabold mb-1 truncate ${
                              isCracked ? 'text-amber-900' : 'text-[#1B4332]'
                            }`}
                            title={isCracked ? 'Cracked / Slightly Broken (Discounted)' : size}
                          >
                            {isCracked ? 'Cracked (Discounted)' : size}
                          </label>
                          <div className="relative">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-[#4A5F57]">
                              ₱
                            </span>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              placeholder={isCracked ? 'Lower price' : (price > 0 ? String(price) : '0.00')}
                              value={eggSizePricesInput[size]}
                              onChange={(e) =>
                                setEggSizePricesInput((prev) => ({
                                  ...prev,
                                  [size]: e.target.value
                                }))
                              }
                              aria-label={`${size} price`}
                              className={`w-full border rounded-lg pl-6 pr-2 py-1.5 text-xs font-mono font-bold focus:outline-none ${
                                isCracked
                                  ? 'bg-white border-amber-300 text-amber-950 focus:border-amber-600'
                                  : 'bg-[#FAF8F5] border-[#D5CFC1] text-[#1B4332] focus:border-emerald-600'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[#4A5F57] font-bold mb-1">Quantity Available:</label>
                <input
                  type="text"
                  required
                  value={quantityAvailable}
                  onChange={(e) => setQuantityAvailable(e.target.value)}
                  className="w-full bg-white border border-[#D5CFC1] rounded-xl px-3 py-2 text-[#1B4332] focus:outline-none focus:border-emerald-500 font-semibold"
                />
              </div>

              {/* FARMER SELLER CONTACT DETAILS (PULLED READ-ONLY FROM ACTIVE MEMBERS & OFFICERS) */}
              <div className="p-3 bg-amber-100/80 border border-amber-200 rounded-xl space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-amber-900 font-bold text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-amber-700" />
                    Selling Farmer / Member Contact:
                  </span>
                  <span className="text-[10px] font-semibold text-amber-800">
                    Sitio &amp; phone auto-filled (read-only) from member profile
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    required
                    aria-label="Select selling member or officer"
                    value={selectedSellerKey}
                    onChange={(e) => applySellerSelection(e.target.value)}
                    className="bg-white border border-[#D5CFC1] rounded-lg px-2.5 py-2 text-[#1B4332] font-semibold focus:outline-none focus:border-amber-500 text-xs"
                  >
                    <option value="">Select active member / officer...</option>
                    <option value={AFA_IGP_SELLER_VALUE}>{AFA_IGP_SELLER_NAME}</option>
                    {selectedSellerKey === LEGACY_SELLER_VALUE && farmerName && (
                      <option value={LEGACY_SELLER_VALUE}>{farmerName} (Current Listing)</option>
                    )}
                    <optgroup label={`Active Members & Officers (${activeSellerMembers.length})`}>
                      {activeSellerMembers.map((m) => {
                        const roleTag = officerRoleByMemberId.get(m.id);
                        return (
                          <option key={m.id} value={m.id}>
                            {m.name}{roleTag ? ` (${roleTag})` : ''}{m.farmLocation ? ` — ${m.farmLocation}` : ''}
                          </option>
                        );
                      })}
                    </optgroup>
                  </select>
                  <div className="relative">
                    <MapPin className="w-3.5 h-3.5 text-[#4A5F57] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      readOnly
                      aria-label="Farmer sitio (read-only)"
                      value={farmerSitio || (selectedSellerKey ? 'No Sitio on profile' : '')}
                      placeholder="Sitio (auto-filled)"
                      className="w-full bg-[#F7F4EF] border border-[#D5CFC1] rounded-lg pl-7 pr-2.5 py-2 text-[#4A5F57] font-semibold text-xs cursor-not-allowed focus:outline-none"
                    />
                  </div>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-emerald-700 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      readOnly
                      aria-label="Farmer phone number (read-only)"
                      value={farmerPhone || (selectedSellerKey ? 'No phone on profile' : '')}
                      placeholder="Phone (auto-filled)"
                      className="w-full bg-[#F7F4EF] border border-[#D5CFC1] rounded-lg pl-7 pr-2.5 py-2 text-[#4A5F57] font-semibold text-xs cursor-not-allowed focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[#4A5F57] font-bold mb-1">Description:</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Short description of the product and its benefits..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-white border border-[#D5CFC1] rounded-xl px-3 py-2 text-[#1B4332] focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[#4A5F57] font-bold mb-1">Specifications / Specs (Optional):</label>
                <input
                  type="text"
                  value={specs}
                  onChange={(e) => setSpecs(e.target.value)}
                  className="w-full bg-white border border-[#D5CFC1] rounded-xl px-3 py-2 text-[#1B4332] focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="publish-checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="rounded bg-white border-[#D5CFC1] text-emerald-600 focus:ring-0 w-4 h-4 cursor-pointer"
                />
                <label htmlFor="publish-checkbox" className="text-[#1B4332] font-bold text-xs cursor-pointer">
                  Publish immediately to Guest Portal and Member Catalog
                </label>
              </div>

              <div className="pt-3 grid grid-cols-2 sm:flex sm:justify-end gap-2.5 border-t border-[#E3EFE6]">
                <button
                  type="button"
                  onClick={() => setShowAddEditModal(false)}
                  className="btn-bevel-secondary px-4 py-2.5 rounded-xl font-extrabold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProcessingImage}
                  className="btn-bevel-forest px-5 py-2.5 rounded-xl font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {isProcessingImage ? 'Processing photo...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ArchiveRecordModal
        isOpen={Boolean(archiveTarget)}
        entityLabel="Product"
        recordTitle={archiveTarget?.name || ''}
        recordSubtitle={archiveTarget ? `${archiveTarget.category} • PHP ${archiveTarget.price.toLocaleString()}` : undefined}
        impactNote="Archiving unpublishes this product from the public catalog and Member Portal. You can restore it anytime."
        onClose={() => setArchiveTarget(null)}
        onConfirm={(reason) => {
          if (archiveTarget) onToggleArchiveProduct?.(archiveTarget.id, true, reason);
          setArchiveTarget(null);
        }}
      />

      <PermanentDeleteModal
        isOpen={Boolean(permDeleteTarget)}
        entityLabel="Product"
        recordTitle={permDeleteTarget?.name || ''}
        recordSubtitle={permDeleteTarget ? `${permDeleteTarget.category}` : undefined}
        archivedDate={permDeleteTarget?.archivedDate}
        archivedBy={permDeleteTarget?.archivedBy}
        archiveReason={permDeleteTarget?.archiveReason}
        onClose={() => setPermDeleteTarget(null)}
        onConfirm={(reason) => {
          if (permDeleteTarget) onDeleteProduct?.(permDeleteTarget.id, reason);
          setPermDeleteTarget(null);
        }}
      />
    </div>
  );
}
