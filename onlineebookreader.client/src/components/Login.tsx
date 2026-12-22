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
import { Link, Navigate, useLocation } from "react-router-dom";

const formSchema = z.object({
    username: z.string().nonempty("Enter your username."),
    password: z.string().nonempty("Enter your password."),
});

function Login() {
    const { state } = useLocation() as { state: { from?: string; accountCreated?: boolean } | null };
    const { token, signIn, sessionExpired } = useAppState();
    const [error, setError] = useState("");

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            username: "",
            password: "",
        },
    });

    async function onSubmit(values: z.infer<typeof formSchema>) {
        setError("");
        const requestBody = JSON.stringify({
            name: values.username,
            password: values.password,
        });

        try {
            const res = await request('/api/auth/login', {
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

    if (token) return <Navigate to={state?.from ?? "/library"} replace />;

    const notice = sessionExpired
        ? "Your session has expired. Sign in to carry on where you left off."
        : state?.accountCreated && "Your account is ready. Sign in to start reading.";

    return (
        <div className="flex min-h-screen items-center justify-center">
            <div className="w-full max-w-sm">
                <Form {...form}>
                    <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
                    <div className="space-y-2 text-center">
                        <h1 className="font-bold text-2xl">Welcome back</h1>
                        <p className="text-muted-foreground text-sm">
                            Enter your credentials to access your account
                        </p>
                    </div>
                    {notice && !error && (
                        <p role="status" className="rounded-md bg-muted p-3 text-sm">{notice}</p>
                    )}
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
                                        autoComplete="current-password"
                                        type="password"
                                        {...field}
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <Button className="w-full" type="submit" disabled={form.formState.isSubmitting}>
                        {form.formState.isSubmitting ? "Signing in…" : "Sign In"}
                    </Button>
                    <p className="text-center text-muted-foreground text-sm">
                        Don't have an account?{" "}
                        <Link className="underline" to="/signup">
                            Sign up
                        </Link>
                    </p>
                    </form>
                </Form>
            </div>
        </div>
    );
};

export default Login;
