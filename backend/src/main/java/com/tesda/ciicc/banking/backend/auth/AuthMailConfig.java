package com.tesda.ciicc.banking.backend.auth;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

/**
 * A small, bounded pool for auth email. Making it bounded is the point: a
 * burst of forgot-password calls must not create unbounded threads, and a full
 * queue drops extra mail instead of slowing the HTTP response.
 */
@Configuration
public class AuthMailConfig {

    @Bean("authMailExecutor")
    public ThreadPoolTaskExecutor authMailExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(200);
        executor.setThreadNamePrefix("auth-mail-");
        // The default AbortPolicy makes the bounded queue visible to OtpMailer,
        // which logs the drop instead of blocking the request thread.
        executor.initialize();
        return executor;
    }
}
