import {Button} from "@/components/ui/button";
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import {Input} from "@/components/ui/input";
import {zodResolver} from "@hookform/resolvers/zod";
import {useForm} from "react-hook-form";
import {z} from "zod";

import { useAppState } from "@/lib/store";
import { request } from "@/lib/api";
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";

const passwordSchema = z.string()
  .min(8, "Password must be at least 8 characters")
  .refine((val) => /[A-Z]/.test(val), "Must contain uppercase letter")
  .refine((val) => /[a-z]/.test(val), "Must contain lowercase letter")
  .refine((val) => /[0-9]/.test(val), "Must contain number")
  .refine((val) => /[!@#$%^&*]/.test(val), "Must contain special character");

const formSchema = z.object({
    username: z.string().trim().nonempty("Choose a username."),
    password: passwordSchema,
    confirmPassword: z.string(),
}).refine(data => data.password === data.confirmPassword, {
    message: "Password must match",
    path: ["confirmPassword"],
});

function Signup() {
    const { token, signIn } = useAppState();
    const [error, setError] = useState("");

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            username: "",
            password: "",
            confirmPassword: "",
        },
    });

    async function onSubmit(values: z.infer<typeof formSchema>) {
        setError("");
        const requestBody = JSON.stringify({
            name: values.username,
            password: values.password,
        });

        try {
            const res = await request('/api/auth/signup', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: requestBody,
            });

            const data = await res.json();
            signIn(data.token, values.username);
        } catch (err) {
            setError((err as Error).message);
        }
    }

    if (token) return <Navigate to="/library" replace />;

    return (
        <div className="flex min-h-screen items-center justify-center">
            <div className="w-full max-w-sm">
                <Form {...form}>
                    <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
                        <div className="space-y-2 text-center">
                            <h1 className="font-bold text-2xl">Welcome</h1>
                            <p className="text-muted-foreground text-sm">
                                Enter your new account credentials
                            </p>
                        </div>
                        {error && (
                            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                                {error}
                            </p>
                        )}
                        <FormField
                            control={form.control}
                            name="username"
                            render={({field}) => (
                                <FormItem>
                                    <FormLabel>Username</FormLabel>
                                    <FormControl>
                                        <Input
                                            className="bg-background"
                                            autoComplete="username"
                                            autoCapitalize="none"
                                            {...field}
                                        />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="password"
                            render={({field}) => (
                                <FormItem>
                                    <FormLabel>Password</FormLabel>
                                    <FormControl>
                                        <Input
                                            className="bg-background"
                                            autoComplete="new-password"
                                            type="password"
                                            {...field}
                                        />
                                    </FormControl>
                                    <p className="text-xs text-muted-foreground">
                                        At least 8 characters, with upper and lower case letters, a number and one of !@#$%^&*
                                    </p>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="confirmPassword"
                            render={({field}) => (
                                <FormItem>
                                    <FormLabel>Confirm Password</FormLabel>
                                    <FormControl>
                                        <Input
                                            className="bg-background"
                                            autoComplete="new-password"
                                            type="password"
                                            {...field}
                                        />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <Button className="w-full" type="submit" disabled={form.formState.isSubmitting}>
                            {form.formState.isSubmitting ? "Creating account…" : "Sign Up"}
                        </Button>
                        <p className="text-center text-muted-foreground text-sm">
                            Already have an account?{" "}
                            <Link className="underline" to="/login">
                                Sign in
                            </Link>
                        </p>
                        </form>
                </Form>
            </div>
        </div>
    );
};

export default Signup;
