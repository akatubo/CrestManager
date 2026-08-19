import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { PropertyCard } from "@/components/property/property-card";
import { SimpleMap } from "@/components/maps/simple-map";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Search, Map, List, Home, KeyRound, Hotel } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Property } from "@shared/schema";

export default function Properties() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedRegion, setSelectedRegion] = useState<string>("all");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"list" | "map">("list");

  const { data: properties = [], isLoading } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  const seedPropertiesMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/seed-properties");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/properties"] });
      toast({
        title: "Sample Properties Added",
        description: "5 sample properties with map locations have been created.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to create sample properties.",
        variant: "destructive",
      });
    },
  });

  const filteredProperties = properties.filter((property) => {
    const matchesSearch = property.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         property.address.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRegion = selectedRegion === "all" || property.region === selectedRegion;
    const matchesType = selectedType === "all" || property.propertyType === selectedType;
    return matchesSearch && matchesRegion && matchesType;
  });

  const regions = Array.from(new Set(properties.map(p => p.region)));
  const propertyTypes = Array.from(new Set(properties.map(p => p.propertyType)));
  const typeLabel = (type: string) => ({
    tenancy_house: "Tenancy House",
    shortlet_apartment: "Shortlet Apartment",
    hotel: "Hotel",
  }[type] || "Unclassified");

  if (isLoading) {
    return (
      <div className="app-container">
        <Header title="Properties" />
        <div className="p-4 pb-nav">
          <div className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-white rounded-lg p-4 shadow-sm border animate-pulse">
                <div className="h-4 bg-gray-200 rounded mb-2"></div>
                <div className="h-3 bg-gray-200 rounded mb-4"></div>
                <div className="grid grid-cols-3 gap-4">
                  <div className="h-8 bg-gray-200 rounded"></div>
                  <div className="h-8 bg-gray-200 rounded"></div>
                  <div className="h-8 bg-gray-200 rounded"></div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <BottomNavigation role={user?.role || "property_manager"} active="properties" />
      </div>
    );
  }

  return (
    <div className="app-container">
      <Header 
        title="Properties" 
        showBack={true}
        action={
          user?.role === "property_manager" || user?.role === "landlord" ? (
            <Link href="/add-property">
              <Button size="sm" className="bg-manager text-white">
                <Plus className="w-4 h-4 mr-1" />
                Add
              </Button>
            </Link>
          ) : undefined
        }
      />
      
      <div className="p-4 pb-nav">
        {/* Search and Filter */}
        <div className="space-y-4 mb-6">
          <div className="relative">
            <Input
              placeholder="Search properties..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
            <Search className="w-4 h-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
          </div>

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex space-x-2">
              <Button
                variant={viewMode === "list" ? "default" : "outline"}
                size="sm"
                onClick={() => setViewMode("list")}
                className={viewMode === "list" ? "bg-manager text-white" : ""}
              >
                List
              </Button>
              <Button
                variant={viewMode === "map" ? "default" : "outline"}
                size="sm"
                onClick={() => setViewMode("map")}
                className={viewMode === "map" ? "bg-manager text-white" : ""}
              >
                <Map className="w-4 h-4 mr-1" />
                Map
              </Button>
            </div>
            
            <div className="flex flex-wrap gap-2">
              <Select value={selectedType} onValueChange={setSelectedType}>
                <SelectTrigger className="w-48">
                  <SelectValue placeholder="All property classes" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All property classes</SelectItem>
                  {propertyTypes.map((type) => (
                    <SelectItem key={type} value={type}>{typeLabel(type)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={selectedRegion} onValueChange={setSelectedRegion}>
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Regions</SelectItem>
                  {regions.map((region) => (
                    <SelectItem key={region} value={region}>{region}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* Properties List */}
        {viewMode === "list" ? (
          <div className="space-y-4">
            {filteredProperties.length === 0 ? (
              <div className="text-center py-8">
                <div className="text-gray-400 mb-4">
                  <Search className="w-12 h-12 mx-auto" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-2">No properties found</h3>
                <p className="text-gray-600 mb-4">
                  {searchTerm || selectedRegion !== "all" 
                    ? "Try adjusting your search or filters"
                    : "No properties have been added yet"
                  }
                </p>
                {properties.length === 0 && user?.role === "property_manager" && (
                  <Button 
                    onClick={() => seedPropertiesMutation.mutate()}
                    disabled={seedPropertiesMutation.isPending}
                    className="bg-manager text-white"
                  >
                    {seedPropertiesMutation.isPending ? "Adding..." : "Add Sample Properties"}
                  </Button>
                )}
              </div>
            ) : (
              filteredProperties.map((property) => (
                <Link key={property.id} href={`/properties/${property.id}`}>
                  <PropertyCard property={property} />
                </Link>
              ))
            )}
          </div>
        ) : (
          <SimpleMap 
            properties={filteredProperties}
            height="500px"
            onPropertySelect={(property: Property) => {
              // Optional: Add analytics or other actions when property is selected
              console.log("Selected property:", property.name);
            }}
          />
        )}
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="properties" />
    </div>
  );
}
