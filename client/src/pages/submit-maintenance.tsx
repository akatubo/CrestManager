import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { FileUpload } from "@/components/ui/file-upload";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { insertMaintenanceRequestSchema } from "@shared/schema";
import { z } from "zod";

const maintenanceSchema = insertMaintenanceRequestSchema.omit({
  requestedBy: true, // This gets set on the server from session
}).extend({
  contactPreferences: z.array(z.string()).optional(),
});

type MaintenanceForm = z.infer<typeof maintenanceSchema>;

export default function SubmitMaintenance() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [uploadedFiles, setUploadedFiles] = useState<string[]>([]);

  // Get tenant's unit data
  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  const form = useForm<MaintenanceForm>({
    resolver: zodResolver(maintenanceSchema),
    defaultValues: {
      title: "",
      description: "",
      category: "",
      priority: "medium" as const,
      location: "",
      unitId: stats?.unit?.id || "",
      propertyId: stats?.unit?.propertyId || "",
      photos: [],
      contactPreferences: [],
    },
  });

  // Update form values when stats data is loaded
  if (stats?.unit && form.getValues("unitId") !== stats.unit.id) {
    form.setValue("unitId", stats.unit.id);
    form.setValue("propertyId", stats.unit.propertyId);
  }

  const maintenanceMutation = useMutation({
    mutationFn: async (data: any) => {
      console.log("Making API request with data:", data);
      try {
        // Use fetch with credentials for authentication
        const response = await fetch("/api/maintenance", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify(data),
        });
        
        console.log("API response status:", response.status);
        
        if (!response.ok) {
          const errorText = await response.text();
          console.error("API error response:", errorText);
          throw new Error(errorText || `Request failed with status ${response.status}`);
        }
        
        const result = await response.json();
        console.log("API success response:", result);
        return result;
      } catch (error) {
        console.error("API request error:", error);
        throw error;
      }
    },
    onSuccess: () => {
      toast({
        title: "Request Submitted",
        description: "Your maintenance request has been submitted successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      setLocation("/tenant");
    },
    onError: (error: Error) => {
      console.error("Maintenance request submission error:", error);
      toast({
        title: "Submission Failed",
        description: error.message || "Failed to submit request. Please try again.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: MaintenanceForm) => {
    console.log("Form submitted with data:", data);
    console.log("Stats data:", stats);
    console.log("Form errors:", form.formState.errors);
    
    // Ensure we have unit and property data
    if (!stats?.unit?.id) {
      toast({
        title: "Error",
        description: "Unable to identify your unit. Please contact support.",
        variant: "destructive",
      });
      return;
    }

    // Validate required fields
    if (!data.title || !data.description || !data.category || !data.location) {
      toast({
        title: "Missing Information",
        description: "Please fill in all required fields.",
        variant: "destructive",
      });
      return;
    }

    // Create the request data without the fields that are auto-generated
    const submitData = {
      title: data.title,
      description: data.description,
      category: data.category,
      priority: data.priority || "medium",
      location: data.location,
      unitId: stats.unit.id,
      propertyId: stats.unit.propertyId,
      photos: uploadedFiles || [],
      // Don't send requestedBy - it gets set on the server
      // Don't send id, createdAt, closedAt, assignedTo - they're auto-generated
    };

    console.log("Submitting maintenance request:", submitData);
    maintenanceMutation.mutate(submitData);
  };

  const handleFileUpload = (files: File[]) => {
    // In a real app, this would upload files and return their URLs/filenames
    const filenames = files.map(file => `${Date.now()}-${file.name}`);
    setUploadedFiles(prev => [...prev, ...filenames]);
    const currentPhotos = form.getValues("photos") || [];
    form.setValue("photos", Array.isArray(currentPhotos) ? [...currentPhotos, ...filenames] : filenames);
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "high": return "priority-high";
      case "medium": return "priority-medium";
      case "low": return "priority-low";
      default: return "priority-medium";
    }
  };

  return (
    <div className="app-container">
      <Header title="Submit Maintenance Request" showBack={true} />

      <div className="p-4 pb-6">
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          {/* Category */}
          <Card>
            <CardContent className="p-4">
              <Label htmlFor="category">Category</Label>
              <Select onValueChange={(value) => form.setValue("category", value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="plumbing">Plumbing</SelectItem>
                  <SelectItem value="electrical">Electrical</SelectItem>
                  <SelectItem value="hvac">HVAC</SelectItem>
                  <SelectItem value="appliances">Appliances</SelectItem>
                  <SelectItem value="general">General Maintenance</SelectItem>
                  <SelectItem value="emergency">Emergency</SelectItem>
                </SelectContent>
              </Select>
              {form.formState.errors.category && (
                <p className="text-sm text-destructive mt-1">
                  {form.formState.errors.category.message}
                </p>
              )}
            </CardContent>
          </Card>

          {/* Title */}
          <Card>
            <CardContent className="p-4">
              <Label htmlFor="title">Issue Title</Label>
              <Input
                id="title"
                placeholder="Brief description of the issue"
                {...form.register("title")}
              />
              {form.formState.errors.title && (
                <p className="text-sm text-destructive mt-1">
                  {form.formState.errors.title.message}
                </p>
              )}
            </CardContent>
          </Card>

          {/* Priority */}
          <Card>
            <CardContent className="p-4">
              <Label>Priority Level</Label>
              <RadioGroup
                value={form.watch("priority")}
                onValueChange={(value) => form.setValue("priority", value as any)}
                className="space-y-2 mt-2"
              >
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="low" id="low" />
                  <Label htmlFor="low" className="flex items-center cursor-pointer">
                    <span className="priority-low text-xs px-2 py-1 rounded-full mr-2">Low</span>
                    <span className="text-sm text-gray-600">Not urgent, can be scheduled</span>
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="medium" id="medium" />
                  <Label htmlFor="medium" className="flex items-center cursor-pointer">
                    <span className="priority-medium text-xs px-2 py-1 rounded-full mr-2">Medium</span>
                    <span className="text-sm text-gray-600">Needs attention within a few days</span>
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="high" id="high" />
                  <Label htmlFor="high" className="flex items-center cursor-pointer">
                    <span className="priority-high text-xs px-2 py-1 rounded-full mr-2">High</span>
                    <span className="text-sm text-gray-600">Urgent, needs immediate attention</span>
                  </Label>
                </div>
              </RadioGroup>
            </CardContent>
          </Card>

          {/* Description */}
          <Card>
            <CardContent className="p-4">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                placeholder="Please describe the issue in detail..."
                rows={4}
                {...form.register("description")}
              />
              {form.formState.errors.description && (
                <p className="text-sm text-destructive mt-1">
                  {form.formState.errors.description.message}
                </p>
              )}
            </CardContent>
          </Card>

          {/* Photo Upload */}
          <Card>
            <CardContent className="p-4">
              <Label>Photos (Optional)</Label>
              <FileUpload
                onFileUpload={handleFileUpload}
                acceptedFileTypes="image/*"
                maxFiles={5}
                maxFileSize={5 * 1024 * 1024} // 5MB
              />
              <p className="text-xs text-gray-500 mt-2">
                You can upload up to 5 photos (max 5MB each)
              </p>
            </CardContent>
          </Card>

          {/* Location in Unit */}
          <Card>
            <CardContent className="p-4">
              <Label htmlFor="location">Location in Unit</Label>
              <Select onValueChange={(value) => form.setValue("location", value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Select location" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="living_room">Living Room</SelectItem>
                  <SelectItem value="kitchen">Kitchen</SelectItem>
                  <SelectItem value="bedroom">Bedroom</SelectItem>
                  <SelectItem value="bathroom">Bathroom</SelectItem>
                  <SelectItem value="balcony">Balcony</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          {/* Contact Preferences */}
          <Card>
            <CardContent className="p-4">
              <Label>Preferred Contact Method</Label>
              <div className="space-y-2 mt-2">
                <div className="flex items-center space-x-2">
                  <Checkbox id="app-notifications" defaultChecked />
                  <Label htmlFor="app-notifications" className="text-sm">
                    In-app notifications
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox id="sms-updates" />
                  <Label htmlFor="sms-updates" className="text-sm">
                    SMS updates
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox id="phone-urgent" />
                  <Label htmlFor="phone-urgent" className="text-sm">
                    Phone call if urgent
                  </Label>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Debug info */}
          <div className="text-xs text-gray-500 p-2 bg-gray-50 rounded">
            <p><strong>Debug Info:</strong></p>
            <p>Unit ID: {stats?.unit?.id || "Not loaded"}</p>
            <p>Form Valid: {form.formState.isValid ? "✅ Yes" : "❌ No"}</p>
            <p>Title: "{form.watch("title") || "Empty"}"</p>
            <p>Category: "{form.watch("category") || "Empty"}"</p>
            <p>Description: "{form.watch("description") || "Empty"}"</p>
            <p>Location: "{form.watch("location") || "Empty"}"</p>
            <p>Priority: "{form.watch("priority") || "medium"}"</p>
            {Object.keys(form.formState.errors).length > 0 && (
              <p>Errors: {JSON.stringify(form.formState.errors)}</p>
            )}
          </div>

          {/* Submit Button */}
          <Button
            type="submit"
            className="w-full bg-tenant text-white py-4 font-semibold hover:bg-green-700"
            disabled={maintenanceMutation.isPending}
          >
            {maintenanceMutation.isPending ? "Submitting..." : "Submit Request"}
          </Button>
        </form>
      </div>
    </div>
  );
}
