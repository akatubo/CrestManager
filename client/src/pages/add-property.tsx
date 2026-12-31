import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FileUpload } from "@/components/ui/file-upload";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { uploadPhoto } from "@/lib/upload-photo";
import { useToast } from "@/hooks/use-toast";
import { insertPropertySchema } from "@shared/schema";
import { Building, Hotel, Home, KeyRound } from "lucide-react";

const propertyFormSchema = insertPropertySchema.extend({
  ownerId: z.string().optional(),
  ownerEmail: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().email("Enter the property owner's exact email").optional(),
  ),
  ownerName: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().min(1).optional(),
  ),
  location: z.object({
    lat: z.number(),
    lng: z.number(),
  }).optional(),
});

type PropertyFormData = z.infer<typeof propertyFormSchema>;

const regions = [
  "Lagos Island",
  "Victoria Island", 
  "Ikoyi",
  "Lekki",
  "Ajah",
  "Ikeja",
  "Surulere",
  "Yaba",
  "Gbagada",
  "Maryland",
  "Festac",
  "Apapa"
];

const propertyTypes = [
  {
    value: "tenancy_house",
    label: "Tenancy House",
    description: "Long-term residential rentals and managed tenancies",
    icon: Home,
  },
  {
    value: "shortlet_apartment",
    label: "Shortlet Apartment",
    description: "Furnished apartments for short and flexible stays",
    icon: KeyRound,
  },
  {
    value: "hotel",
    label: "Hotel",
    description: "Hotel rooms, suites, and hospitality operations",
    icon: Hotel,
  },
] as const;

export default function AddProperty() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const form = useForm({
    resolver: zodResolver(propertyFormSchema),
    defaultValues: {
      name: "",
      propertyType: "tenancy_house",
      address: "",
      region: "",
      status: "active",
      ownerId: "",
      ownerEmail: "",
      ownerName: "",
    },
  });

  const createPropertyMutation = useMutation({
    mutationFn: async (data: PropertyFormData) => {
      const photoUrls = await Promise.all(photoFiles.map(uploadPhoto));
      const res = await apiRequest("POST", "/api/properties", { ...data, photoUrls });
      return res.json();
    },
    onSuccess: (newProperty) => {
      queryClient.invalidateQueries({ queryKey: ["/api/properties"] });
      toast({
        title: "Property Created",
        description: !newProperty.ownerTemporaryPassword
          ? `${newProperty.name} has been added successfully.`
          : newProperty.ownerInviteEmailSent
            ? `${newProperty.name} has been added. An invitation email was sent to the new owner account.`
            : `${newProperty.name} has been added. Owner account created — share this one-time temporary password securely: ${newProperty.ownerTemporaryPassword}`,
      });
      setLocation("/properties");
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create property.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: PropertyFormData) => {
    if (user?.role === "property_manager" && !data.ownerEmail) {
      toast({
        title: "Enter the property owner's email",
        description: "Use the exact email of an existing property-owner account.",
        variant: "destructive",
      });
      return;
    }
    createPropertyMutation.mutate(data);
  };

  return (
    <div className="app-container">
      <Header 
        title="Add Property" 
        showBack={true}
        bgColor={user?.role === "landlord" ? "bg-landlord" : "bg-manager"}
      />
      
      <div className="p-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <Building className="w-5 h-5 mr-2 text-manager" />
              Property Details
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="propertyType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Property class</FormLabel>
                      <div className="grid gap-3 md:grid-cols-3">
                        {propertyTypes.map((propertyType) => {
                          const Icon = propertyType.icon;
                          const selected = field.value === propertyType.value;
                          return (
                            <button
                              key={propertyType.value}
                              type="button"
                              onClick={() => field.onChange(propertyType.value)}
                              className={`rounded-xl border p-4 text-left transition ${
                                selected
                                  ? "border-manager bg-blue-50 ring-2 ring-blue-100"
                                  : "border-gray-200 hover:border-blue-200 hover:bg-gray-50"
                              }`}
                            >
                              <Icon className={`mb-3 h-5 w-5 ${selected ? "text-manager" : "text-gray-500"}`} />
                              <p className="text-sm font-semibold text-gray-900">{propertyType.label}</p>
                              <p className="mt-1 text-xs leading-5 text-gray-500">{propertyType.description}</p>
                            </button>
                          );
                        })}
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {user?.role === "property_manager" && (
                  <>
                    <FormField
                      control={form.control}
                      name="ownerEmail"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Property owner email</FormLabel>
                          <FormControl>
                            <Input
                              type="email"
                              autoComplete="off"
                              placeholder="owner@example.com"
                              {...field}
                              value={String(field.value ?? "")}
                            />
                          </FormControl>
                          <p className="text-xs text-muted-foreground">
                            If an owner account already exists for this email, the property links to it. Otherwise a new owner account is created and invited.
                          </p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="ownerName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Property owner name</FormLabel>
                          <FormControl>
                            <Input
                              autoComplete="off"
                              placeholder="Only needed when inviting a new owner"
                              {...field}
                              value={String(field.value ?? "")}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </>
                )}

                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Property Name</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="e.g., Sunrise Apartments"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="address"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Address</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="e.g., 123 Victoria Island Road"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="region"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Region</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a region" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {regions.map((region) => (
                            <SelectItem key={region} value={region}>
                              {region}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Status</FormLabel>
                      <Select 
                        onValueChange={field.onChange} 
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="active">Active</SelectItem>
                          <SelectItem value="inactive">Inactive</SelectItem>
                          <SelectItem value="under_maintenance">Under Maintenance</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div>
                  <Label>Photos (optional)</Label>
                  <FileUpload onFileUpload={(newFiles) => setPhotoFiles((prev) => [...prev, ...newFiles])} acceptedFileTypes="image/*" maxFiles={10} maxFileSize={5 * 1024 * 1024} />
                  <p className="text-xs text-muted-foreground mt-2">
                    {photoFiles.length} photo{photoFiles.length === 1 ? "" : "s"} selected · max 5 MB each
                  </p>
                </div>

                <div className="flex space-x-3 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1"
                    onClick={() => setLocation("/properties")}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="flex-1 bg-manager text-white hover:bg-green-700"
                    disabled={createPropertyMutation.isPending}
                  >
                    {createPropertyMutation.isPending ? "Creating..." : "Create Property"}
                  </Button>
                </div>
              </form>
            </Form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}