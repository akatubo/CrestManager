import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Header } from "@/components/layout/header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { FileUpload } from "@/components/ui/file-upload";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

export default function SubmitMaintenance() {
  const [, setLocation] = useLocation(); const { toast } = useToast(); const qc = useQueryClient();
  const stats = useQuery<any>({ queryKey: ["/api/dashboard/stats"] }); const [files,setFiles]=useState<File[]>([]);
  const [form,setForm]=useState({title:"",description:"",category:"",priority:"medium",location:""});
  const [error,setError]=useState("");
  const mutation=useMutation({mutationFn:async()=>{if(!stats.data?.unit?.id) throw new Error("Your unit is not linked to this account.");if(!form.title||!form.description||!form.category||!form.location) throw new Error("Complete all required fields.");let photos:string[]=[];for(const file of files){const body=new FormData();body.append("file",file);const r=await fetch("/api/upload",{method:"POST",body,credentials:"include"});if(!r.ok)throw new Error("A photo could not be uploaded.");const result=await r.json();const uploaded=String(result.url||result.path||result.filename||"");photos.push(uploaded.startsWith("/")?uploaded:`/${uploaded.replace(/^\/+/,"")}`);}return apiRequest("POST","/api/maintenance",{...form,unitId:stats.data.unit.id,propertyId:stats.data.unit.propertyId,photos});},onSuccess:()=>{qc.invalidateQueries({queryKey:["/api/maintenance"]});toast({title:"Request submitted",description:"Your property team has been notified."});setLocation("/tenant");},onError:(e:Error)=>setError(e.message)});
  const update=(key:string,value:string)=>setForm(v=>({...v,[key]:value}));
  return <div className="app-container"><Header title="Submit a repair" subtitle="Tell us what needs attention" showBack bgColor="bg-tenant"/><main className="p-4 sm:p-6 pb-8 max-w-2xl mx-auto"><form onSubmit={e=>{e.preventDefault();setError("");mutation.mutate()}} className="space-y-4">
    {error&&<div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    <Card><CardContent className="p-5 space-y-4"><div><Label>Issue title</Label><Input value={form.title} onChange={e=>update("title",e.target.value)} placeholder="e.g. Kitchen tap is leaking" /></div><div><Label>Category</Label><Select value={form.category} onValueChange={v=>update("category",v)}><SelectTrigger><SelectValue placeholder="Choose a category"/></SelectTrigger><SelectContent>{["plumbing","electrical","hvac","appliances","general","emergency"].map(v=><SelectItem key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</SelectItem>)}</SelectContent></Select></div><div><Label>Location in unit</Label><Select value={form.location} onValueChange={v=>update("location",v)}><SelectTrigger><SelectValue placeholder="Choose a location"/></SelectTrigger><SelectContent>{["living_room","kitchen","bedroom","bathroom","balcony","other"].map(v=><SelectItem key={v} value={v}>{v.replace("_"," ")}</SelectItem>)}</SelectContent></Select></div><div><Label>Description</Label><Textarea rows={5} value={form.description} onChange={e=>update("description",e.target.value)} placeholder="Include what happened and when you first noticed it."/></div></CardContent></Card>
    <Card><CardContent className="p-5"><Label>Priority</Label><RadioGroup value={form.priority} onValueChange={v=>update("priority",v)} className="mt-3 grid sm:grid-cols-3 gap-3">{[["low","Can wait"],["medium","Needs attention"],["high","Urgent"]].map(([v,t])=><label key={v} className="flex items-center gap-2 rounded-lg border p-3 cursor-pointer"><RadioGroupItem value={v} id={v}/><span className="capitalize text-sm">{v}<small className="block text-muted-foreground">{t}</small></span></label>)}</RadioGroup></CardContent></Card>
    <Card><CardContent className="p-5"><Label>Photos (optional)</Label><FileUpload onFileUpload={setFiles} acceptedFileTypes="image/*" maxFiles={5} maxFileSize={5*1024*1024}/><p className="text-xs text-muted-foreground mt-2">{files.length} photo{files.length===1?"":"s"} selected · max 5 MB each</p></CardContent></Card>
    <Button type="submit" className="w-full bg-tenant text-white" disabled={mutation.isPending||stats.isLoading}>{mutation.isPending?"Submitting…":"Submit request"}</Button>
  </form></main></div>;
}