import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { 
  User, 
  Bell, 
  CreditCard, 
  Shield, 
  Mail,
  Phone,
  Key,
  AlertTriangle,
  Check,
  Settings
} from "lucide-react";

export default function LandlordSettings() {
  const { user, logoutMutation } = useAuth();
  const { toast } = useToast();
  const [emailNotifications, setEmailNotifications] = useState(user?.emailNotifications ?? true);
  const [smsNotifications, setSmsNotifications] = useState(user?.smsNotifications ?? false);
  const [maintenanceAlerts, setMaintenanceAlerts] = useState(user?.maintenanceAlerts ?? true);
  const [paymentReminders, setPaymentReminders] = useState(user?.paymentReminders ?? true);

  const [name, setName] = useState(user?.name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  useEffect(() => {
    setName(user?.name || "");
    setPhone(user?.phone || "");
    setEmailNotifications(user?.emailNotifications ?? true);
    setSmsNotifications(user?.smsNotifications ?? false);
    setMaintenanceAlerts(user?.maintenanceAlerts ?? true);
    setPaymentReminders(user?.paymentReminders ?? true);
  }, [
    user?.name,
    user?.phone,
    user?.emailNotifications,
    user?.smsNotifications,
    user?.maintenanceAlerts,
    user?.paymentReminders,
  ]);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  const { data: stats } = useQuery<any>({ queryKey: ["/api/dashboard/stats"] });

  const saveProfileMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", "/api/user", { name, phone });
      return res.json();
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["/api/user"], updated);
      toast({
        title: "Profile Updated",
        description: "Your profile information has been saved successfully.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to update profile",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const saveNotificationsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", "/api/user", {
        emailNotifications,
        smsNotifications,
        maintenanceAlerts,
        paymentReminders,
      });
      return res.json();
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["/api/user"], updated);
      toast({
        title: "Notification Settings Updated",
        description: "Your notification preferences have been saved.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to update notification settings",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: async () => {
      if (newPassword !== confirmNewPassword) {
        throw new Error("New password and confirmation do not match");
      }
      await apiRequest("PATCH", "/api/user/password", { currentPassword, newPassword });
    },
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      toast({
        title: "Password Changed",
        description: "Your password has been updated successfully.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to change password",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  return (
    <div className="app-container">
      <Header 
        title="Account Settings"
        subtitle="Manage your preferences"
        showNotifications={true}
        bgColor="bg-landlord"
        action={
          <Button 
            variant="ghost" 
            size="sm" 
            className="text-white hover:bg-white/20"
            onClick={() => logoutMutation.mutate()}
          >
            Sign Out
          </Button>
        }
      />

      <div className="p-4 pb-nav">
        {/* Profile Information */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <User className="w-5 h-5 mr-2 text-landlord" />
              Profile Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="name">Full Name</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your full name"
                />
              </div>
              <div>
                <Label htmlFor="phone">Phone Number</Label>
                <Input
                  id="phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Enter phone number"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                defaultValue={user?.email || ""}
                disabled
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Contact support to change the email address on your account.
              </p>
            </div>
            <Button
              onClick={() => saveProfileMutation.mutate()}
              disabled={saveProfileMutation.isPending}
              className="bg-landlord text-white hover:bg-purple-700"
            >
              <Check className="w-4 h-4 mr-2" />
              {saveProfileMutation.isPending ? "Saving..." : "Save Profile"}
            </Button>
          </CardContent>
        </Card>

        {/* Notification Preferences */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <Bell className="w-5 h-5 mr-2 text-landlord" />
              Notification Preferences
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <Mail className="w-4 h-4 text-gray-600 mr-2" />
                <div>
                  <p className="font-medium text-gray-900">Email Notifications</p>
                  <p className="text-sm text-gray-500">Receive updates via email</p>
                </div>
              </div>
              <Switch 
                checked={emailNotifications} 
                onCheckedChange={setEmailNotifications}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <Phone className="w-4 h-4 text-gray-600 mr-2" />
                <div>
                  <p className="font-medium text-gray-900">SMS Notifications</p>
                  <p className="text-sm text-gray-500">Receive text message alerts</p>
                </div>
              </div>
              <Switch 
                checked={smsNotifications} 
                onCheckedChange={setSmsNotifications}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <AlertTriangle className="w-4 h-4 text-gray-600 mr-2" />
                <div>
                  <p className="font-medium text-gray-900">Maintenance Alerts</p>
                  <p className="text-sm text-gray-500">Get notified of urgent repairs</p>
                </div>
              </div>
              <Switch 
                checked={maintenanceAlerts} 
                onCheckedChange={setMaintenanceAlerts}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <CreditCard className="w-4 h-4 text-gray-600 mr-2" />
                <div>
                  <p className="font-medium text-gray-900">Payment Reminders</p>
                  <p className="text-sm text-gray-500">Remind tenants about due rent</p>
                </div>
              </div>
              <Switch 
                checked={paymentReminders} 
                onCheckedChange={setPaymentReminders}
              />
            </div>

            <Button
              onClick={() => saveNotificationsMutation.mutate()}
              disabled={saveNotificationsMutation.isPending}
              variant="outline"
              className="w-full"
            >
              <Check className="w-4 h-4 mr-2" />
              {saveNotificationsMutation.isPending ? "Saving..." : "Save Notification Settings"}
            </Button>
          </CardContent>
        </Card>

        {/* Security Settings */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <Shield className="w-5 h-5 mr-2 text-landlord" />
              Security & Privacy
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-3 rounded-lg border space-y-3">
              <div className="flex items-center">
                <Key className="w-5 h-5 text-gray-600 mr-3" />
                <div>
                  <p className="font-medium text-gray-900">Change Password</p>
                  <p className="text-sm text-gray-500">Update your account password</p>
                </div>
              </div>
              <Input
                type="password"
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <Input
                type="password"
                placeholder="New password (min. 8 characters)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <Input
                type="password"
                placeholder="Confirm new password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
              />
              <Button
                variant="outline"
                size="sm"
                disabled={
                  changePasswordMutation.isPending ||
                  !currentPassword ||
                  !newPassword ||
                  !confirmNewPassword
                }
                onClick={() => changePasswordMutation.mutate()}
              >
                {changePasswordMutation.isPending ? "Changing..." : "Change Password"}
              </Button>
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg border">
              <div className="flex items-center">
                <Shield className="w-5 h-5 text-gray-600 mr-3" />
                <div>
                  <p className="font-medium text-gray-900">Two-Factor Authentication</p>
                  <p className="text-sm text-gray-500">Add extra security to your account</p>
                </div>
              </div>
              <Badge variant="secondary">Not Enabled</Badge>
            </div>
          </CardContent>
        </Card>

        {/* Account Information */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <Settings className="w-5 h-5 mr-2 text-landlord" />
              Account Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-gray-600">Account Type</span>
              <Badge className="bg-landlord text-white">Landlord</Badge>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600">Member Since</span>
              <span className="text-gray-900">
                {user?.createdAt
                  ? new Date(user.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" })
                  : "—"}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600">Account Status</span>
              <Badge variant="default" className="bg-green-600">Active</Badge>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600">Properties Owned</span>
              <span className="text-gray-900">
                {stats?.totalProperties ?? 0} {stats?.totalProperties === 1 ? "property" : "properties"}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Support & Help */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="text-gray-900">Support & Help</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button variant="outline" className="w-full justify-start">
              <Mail className="w-4 h-4 mr-2" />
              Contact Support
            </Button>
            <Button variant="outline" className="w-full justify-start">
              <Settings className="w-4 h-4 mr-2" />
              Help Center
            </Button>
            <Button variant="outline" className="w-full justify-start">
              <AlertTriangle className="w-4 h-4 mr-2" />
              Report a Problem
            </Button>
          </CardContent>
        </Card>
      </div>

      <BottomNavigation role="landlord" active="" />
    </div>
  );
}