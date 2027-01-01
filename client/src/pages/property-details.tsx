import { useParams, Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FileUpload } from "@/components/ui/file-upload";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { uploadPhoto } from "@/lib/upload-photo";
import { MapPin, Edit, Plus, Users, Home, Wrench, Hotel, KeyRound, X } from "lucide-react";
import type { Property, Unit } from "@shared/schema";
import type { FinancialSummary, MaintenanceRequest } from "@shared/schema";

export default function PropertyDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: "", address: "", region: "", description: "", status: "active" });
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  const { data: property, isLoading: propertyLoading } = useQuery<Property>({
    queryKey: ["/api/properties", id],
  });

  const access = useAccess();
  const seesRepairs = access.can("maintenance") || access.sees("maintenance");
  const canEdit = !access.team && (user?.role === "property_manager" || user?.role === "landlord");
  const { data: units = [], isLoading: unitsLoading } = useQuery<Unit[]>({
    queryKey: ["/api/properties", id, "units"],
  });
  const { data: requests = [] } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
    enabled: seesRepairs,
  });
  const summary = useQuery<FinancialSummary>({ queryKey: ["/api/financial-summary"], enabled: access.sees("rent") });
  const contact = useQuery<{ name: string | null }>({ queryKey: ["/api/properties", id, "contact"] });
  const changeRentalType = useMutation({
    mutationFn: ({ unitId, rentalType }: { unitId: string; rentalType: string }) => apiRequest("PATCH", `/api/units/${unitId}`, { rentalType }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/properties", id, "units"] });
      toast({ title: "Rental type updated" });
    },
    onError: (error: Error) => toast({ title: "Could not change rental type", description: error.message, variant: "destructive" }),
  });
  const saveProperty = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PATCH", `/api/properties/${id}`, draft);
      try { return await response.json(); } catch { return null; }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/properties", id] });
      queryClient.invalidateQueries({ queryKey: ["/api/properties"] });
      setEditing(false);
      toast({ title: "Property updated", description: "The persisted property record has been refreshed." });
    },
    onError: (error: Error) => toast({ title: "Could not update property", description: error.message, variant: "destructive" }),
  });

  const updatePhotosMutation = useMutation({
    mutationFn: async (photoUrls: string[]) => {
      const response = await apiRequest("PATCH", `/api/properties/${id}`, { photoUrls });
      try { return await response.json(); } catch { return null; }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/properties", id] });
      queryClient.invalidateQueries({ queryKey: ["/api/properties"] });
    },
    onError: (error: Error) => toast({ title: "Could not update photos", description: error.message, variant: "destructive" }),
  });

  const handleAddPhotos = async (files: File[]) => {
    if (!property) return;
    setUploadingPhotos(true);
    try {
      const newUrls = await Promise.all(files.map(uploadPhoto));
      await updatePhotosMutation.mutateAsync([...(property.photoUrls || []), ...newUrls]);
    } catch (error: any) {
      toast({ title: "Could not upload photo", description: error.message, variant: "destructive" });
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleRemovePhoto = (url: string) => {
    if (!property) return;
    updatePhotosMutation.mutate((property.photoUrls || []).filter((existing) => existing !== url));
  };

  if (propertyLoading || unitsLoading) {
    return (
      <div className="app-container">
        <Header title="Property Details" showBack={true} />
        <div className="p-4 pb-nav">
          <div className="animate-pulse space-y-4">
            <div className="h-40 bg-gray-200 rounded-lg"></div>
            <div className="h-4 bg-gray-200 rounded"></div>
            <div className="h-3 bg-gray-200 rounded"></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="h-20 bg-gray-200 rounded-lg"></div>
              <div className="h-20 bg-gray-200 rounded-lg"></div>
            </div>
          </div>
        </div>
        <BottomNavigation role={user?.role || "property_manager"} active="properties" />
      </div>
    );
  }

  if (!property) {
    return (
      <div className="app-container">
        <Header title="Property Details" showBack={true} />
        <div className="p-4 pb-nav">
          <div className="text-center py-8">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Property not found</h3>
            <p className="text-gray-600">The property you're looking for doesn't exist.</p>
          </div>
        </div>
        <BottomNavigation role={user?.role || "property_manager"} active="properties" />
      </div>
    );
  }

  const occupiedUnits = units.filter(unit => unit.status === "occupied").length;
  const vacantUnits = units.filter(unit => unit.status === "vacant").length;
  const openRequests = requests.filter(
    (request) =>
      request.propertyId === property.id &&
      request.status !== "closed" &&
      request.status !== "completed",
  ).length;
  const occupancyRate = units.length > 0 ? Math.round((occupiedUnits / units.length) * 100) : 0;
  const rentDue = summary.data?.properties.find((row) => row.propertyId === property.id)?.expectedRent;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "active":
        return <Badge className="status-active">Active</Badge>;
      case "inactive":
        return <Badge className="status-inactive">Inactive</Badge>;
      case "under_maintenance":
        return <Badge className="status-under-maintenance">Under Maintenance</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  const propertyTypeLabel = {
    tenancy_house: "Tenancy House",
    shortlet_apartment: "Shortlet Apartment",
    hotel: "Hotel",
  }[property.propertyType] || "Unclassified";

  const PropertyTypeIcon = property.propertyType === "hotel"
    ? Hotel
    : property.propertyType === "shortlet_apartment"
      ? KeyRound
      : Home;

  const getUnitStatusBadge = (status: string) => {
    switch (status) {
      case "occupied":
        return <Badge className="status-occupied">Occupied</Badge>;
      case "vacant":
        return <Badge className="status-vacant">Vacant</Badge>;
      case "reserved":
        return <Badge className="status-maintenance">Maintenance</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  return (
    <div className="app-container">
      <Header 
        title="Property Details" 
        showBack={true}
        action={
          canEdit
            ? <span className="text-xs text-white/80">Persisted portfolio record</span>
            : undefined
        }
      />

      <div className="p-4 pb-nav">
        {/* Property Header */}
        <Card className="mb-4">
          <CardContent className="p-4">
            {property.photoUrls && property.photoUrls.length > 0 ? (
              <img
                src={property.photoUrls[0]}
                alt={property.name}
                className="mb-4 h-32 w-full rounded-lg object-cover"
              />
            ) : (
              <div className="mb-4 flex h-32 items-end rounded-lg bg-[linear-gradient(135deg,var(--primary),var(--secondary))] p-4">
                <PropertyTypeIcon className="h-9 w-9 text-white/90" aria-hidden="true" />
              </div>
            )}
            
            <h2 className="text-xl font-bold text-gray-900 mb-2">{property.name}</h2>
            <p className="text-gray-600 mb-3">{property.address}</p>
            {contact.data?.name && <p className="mb-3 text-sm text-gray-700">Looked after by <span className="font-medium">{contact.data.name}</span></p>}
            
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {getStatusBadge(property.status)}
                <Badge variant="outline" className="border-blue-200 text-blue-700">
                  <PropertyTypeIcon className="mr-1 h-3 w-3" />
                  {propertyTypeLabel}
                </Badge>
              </div>
              <Button variant="outline" size="sm" className="text-manager" onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(property.address)}`, "_blank", "noopener,noreferrer")}>
                <MapPin className="w-4 h-4 mr-1" />
                View on Map
              </Button>
            </div>
          </CardContent>
        </Card>
        {canEdit && (
          <Card className="mb-4 border-[var(--primary)]/20">
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div><h3 className="font-semibold">Property record</h3><p className="text-sm text-muted-foreground">Edit only the fields stored on this property.</p></div>
                <Button size="sm" variant={editing ? "outline" : "default"} onClick={() => { if (editing) setEditing(false); else { setDraft({ name: property.name, address: property.address, region: property.region, description: property.description || "", status: property.status }); setEditing(true); } }}><Edit className="mr-1 h-4 w-4" />{editing ? "Cancel" : "Edit"}</Button>
              </div>
              {editing && <div className="mt-5 grid gap-4 md:grid-cols-2">
                <div><Label htmlFor="property-name">Name</Label><Input id="property-name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
                <div><Label htmlFor="property-region">Region</Label><Input id="property-region" value={draft.region} onChange={(event) => setDraft({ ...draft, region: event.target.value })} /></div>
                <div className="md:col-span-2"><Label htmlFor="property-address">Address</Label><Input id="property-address" value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} /></div>
                <div className="md:col-span-2"><Label htmlFor="property-description">Description</Label><Textarea id="property-description" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></div>
                <div><Label htmlFor="property-status">Status</Label><select id="property-status" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option><option value="under_maintenance">Under maintenance</option></select></div>
                <div className="flex items-end"><Button disabled={!draft.name || !draft.address || !draft.region || saveProperty.isPending} onClick={() => saveProperty.mutate()}>{saveProperty.isPending ? "Saving…" : "Save property changes"}</Button></div>
              </div>}
            </CardContent>
          </Card>
        )}
        {canEdit && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <h3 className="mb-3 font-semibold">Photos</h3>
              {property.photoUrls && property.photoUrls.length > 0 && (
                <div className="mb-3 grid grid-cols-3 gap-2">
                  {property.photoUrls.map((url) => (
                    <div key={url} className="group relative">
                      <img src={url} alt="Property" className="h-20 w-full rounded-md object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(url)}
                        disabled={updatePhotosMutation.isPending}
                        className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100"
                        aria-label="Remove photo"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <FileUpload onFileUpload={handleAddPhotos} acceptedFileTypes="image/*" maxFiles={10} maxFileSize={5 * 1024 * 1024} />
              {uploadingPhotos && <p className="mt-2 text-xs text-muted-foreground">Uploading…</p>}
            </CardContent>
          </Card>
        )}

        {/* Quick Stats */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-gray-900">{units.length}</p>
              <p className="text-sm text-gray-600">Total Units</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-success">{occupancyRate}%</p>
              <p className="text-sm text-gray-600">Occupancy</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-gray-900">{rentDue === undefined || rentDue === null ? "—" : `₦${rentDue.toLocaleString("en-NG")}`}</p>
              <p className="text-sm text-gray-600">Rent due this month</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-warning">{seesRepairs ? openRequests : "—"}</p>
              <p className="text-sm text-gray-600">Open Work Orders</p>
            </CardContent>
          </Card>
        </div>

        {property.propertyType === "hotel" && opens(access, "/hotels") && (user?.role === "property_manager" || user?.role === "landlord") && (
          <Card className="mb-4"><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0"><h3 className="font-semibold text-gray-900">Hotel figures and payouts</h3><p className="text-sm text-gray-600">Occupancy, revenue and what the hotel pays out. You don't need to add each room as a unit.</p></div>
            <Link href={`/hotels/${id}`}><Button size="sm">Open</Button></Link>
          </CardContent></Card>
        )}

        {/* Units List */}
        <Card>
          <div className="p-4 border-b border-gray-200 flex items-center justify-between">
            <h3 className="font-semibold text-gray-900">Units</h3>
            {access.can("units") && (user?.role === "property_manager" || user?.role === "landlord") && (
              <Link href="/add-unit">
                <Button size="sm" variant="outline" className="text-manager border-manager" data-testid="button-add-unit">
                  <Plus className="w-4 h-4 mr-1" />
                  Add Unit
                </Button>
              </Link>
            )}
          </div>
          <div className="divide-y divide-gray-200">
            {units.length === 0 ? (
              <div className="p-8 text-center">
                <Home className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <h4 className="font-medium text-gray-900 mb-2">No units added</h4>
                <p className="text-sm text-gray-600">Start by adding units to this property</p>
              </div>
            ) : (
              units.map((unit) => (
                <div key={unit.id} className="p-4 flex items-center justify-between">
                  <div className="flex items-center">
                    <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
                      <span className="font-semibold text-gray-700">{unit.unitNumber}</span>
                    </div>
                    <div>
                      <p className="font-medium text-gray-900">Unit {unit.unitNumber}</p>
                      <p className="text-sm text-gray-600">₦{parseFloat(unit.rentAmount).toLocaleString()}/{unit.rentalType === "tenancy" ? "month" : "night"}</p>
                      <select
                        aria-label={`How unit ${unit.unitNumber} is let`}
                        className="mt-1 rounded border bg-background px-2 py-1 text-xs"
                        value={unit.rentalType}
                        disabled={!access.can("units") || !!unit.currentTenantId || changeRentalType.isPending}
                        onChange={(event) => changeRentalType.mutate({ unitId: unit.id, rentalType: event.target.value })}
                      >
                        <option value="tenancy">Long-term tenant</option>
                        <option value="shortlet">Shortlet</option>
                        <option value="hotel">Hotel</option>
                      </select>
                      {unit.rentalType === "shortlet" && opens(access, "/shortlets") && <Link href={`/shortlets/units/${unit.id}`} className="mt-1 block text-sm text-blue-700 underline">Prices and calendars</Link>}
                      {unit.rentalType === "hotel" && opens(access, "/hotels") && <Link href={`/hotels/${id}`} className="mt-1 block text-sm text-blue-700 underline">Hotel figures and payouts</Link>}
                    </div>
                  </div>
                  <div className="text-right">
                    {getUnitStatusBadge(unit.status)}
                    {unit.currentTenantId && (
                      <p className="text-xs text-gray-500 mt-1">Tenant ID: {unit.currentTenantId.slice(-8)}</p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Activity Summary */}
        <Card className="mt-4">
          <div className="p-4 border-b border-gray-200">
            <h3 className="font-semibold text-gray-900">Recent Activity</h3>
          </div>
          <div className="p-4">
            <div className="space-y-3">
              {seesRepairs && <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-warning rounded-full flex items-center justify-center">
                  <Wrench className="w-4 h-4 text-white" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-gray-900">Maintenance requests pending</p>
                  <p className="text-xs text-gray-600">{openRequests} persisted requests require attention</p>
                  <p className="text-xs text-gray-500 mt-1">Current status</p>
                </div>
              </div>}
              
              <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-success rounded-full flex items-center justify-center">
                  <Users className="w-4 h-4 text-white" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-gray-900">High occupancy rate</p>
                  <p className="text-xs text-gray-600">{occupancyRate}% of units are occupied</p>
                  <p className="text-xs text-gray-500 mt-1">Current status</p>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="properties" />
    </div>
  );
}
